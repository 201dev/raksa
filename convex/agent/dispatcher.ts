import { internalMutation } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { v } from "convex/values";
import {
  isAllowedRezaTool,
  TOOL_ARG_SCHEMAS,
  type ToolResultEnvelope,
} from "../../shared/schemas/agentTools";
import { appendAuditEvent } from "../lib/audit";
import { getServerNowMs } from "../lib/clock";
import {
  runGetPreviousInvoice,
  runLookupProductSpec,
  runSearchDealerHistory,
  runSearchPricelist,
} from "./tools/searchTools";
import { runCompareEvidence, runEvaluateOffer } from "./tools/evaluationTools";

export const dispatchTool = internalMutation({
  args: {
    storeId: v.id("stores"),
    caseId: v.id("recoveryCases"),
    orderId: v.id("orders"),
    baseRevision: v.number(),
    toolName: v.string(),
    rawArgsJson: v.string(),
  },
  handler: async (ctx, args): Promise<ToolResultEnvelope> => {
    const readAt = getServerNowMs();

    if (!isAllowedRezaTool(args.toolName)) {
      await appendAuditEvent(ctx, {
        storeId: args.storeId,
        caseId: args.caseId,
        orderId: args.orderId,
        type: "DISALLOWED_TOOL_ATTEMPT",
        actor: "REZA",
        outcome: "BLOCKED",
        meta: JSON.stringify({ attemptedTool: args.toolName }),
      });
      return {
        status: "ERROR",
        tool: args.toolName,
        readAt,
        evidenceRefs: [],
        errorCode: "DISALLOWED_TOOL",
        errorMessage: `Alat '${args.toolName}' tidak diizinkan untuk model.`,
      };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(args.rawArgsJson);
    } catch {
      return {
        status: "ERROR",
        tool: args.toolName,
        readAt,
        evidenceRefs: [],
        errorCode: "INVALID_ARGS",
        errorMessage: "Argumen alat bukan JSON valid.",
      };
    }

    const schema = TOOL_ARG_SCHEMAS[args.toolName];
    const validated = schema.safeParse(parsedJson);
    if (!validated.success) {
      return {
        status: "ERROR",
        tool: args.toolName,
        readAt,
        evidenceRefs: [],
        errorCode: "INVALID_ARGS",
        errorMessage: validated.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      };
    }

    switch (args.toolName) {
      case "search_dealer_history": {
        const input = TOOL_ARG_SCHEMAS.search_dealer_history.parse(validated.data);
        return runSearchDealerHistory(ctx, args.storeId, readAt, input);
      }

      case "search_pricelist": {
        const input = TOOL_ARG_SCHEMAS.search_pricelist.parse(validated.data);
        return runSearchPricelist(ctx, args.storeId, readAt, input);
      }

      case "lookup_product_spec": {
        const input = TOOL_ARG_SCHEMAS.lookup_product_spec.parse(validated.data);
        return runLookupProductSpec(ctx, args.storeId, readAt, input);
      }

      case "get_previous_invoice": {
        const input = TOOL_ARG_SCHEMAS.get_previous_invoice.parse(validated.data);
        return runGetPreviousInvoice(ctx, args.storeId, readAt, input);
      }

      case "compare_evidence": {
        const input = TOOL_ARG_SCHEMAS.compare_evidence.parse(validated.data);
        return runCompareEvidence(ctx, args.storeId, readAt, input);
      }

      case "evaluate_offer": {
        const input = TOOL_ARG_SCHEMAS.evaluate_offer.parse(validated.data);
        return runEvaluateOffer(ctx, args.storeId, args.orderId, readAt, input);
      }

      case "draft_clarification": {
        const input = TOOL_ARG_SCHEMAS.draft_clarification.parse(validated.data);
        const existingReqs = await ctx.db
          .query("requests")
          .withIndex("by_store_case", (q) =>
            q.eq("storeId", args.storeId).eq("caseId", args.caseId),
          )
          .collect();
        const nextVersion = existingReqs.length + 1;

        const requestId = await ctx.db.insert("requests", {
          storeId: args.storeId,
          caseId: args.caseId,
          orderId: args.orderId,
          role: "DEALER",
          subject: `Klarifikasi: ${input.missingFields.join(", ")}`,
          recipient: input.recipientId,
          requestVersion: nextVersion,
          body: input.text,
          status: "DRAFT",
          expiresAt: readAt + 24 * 3_600_000,
          createdAt: readAt,
        });

        await appendAuditEvent(ctx, {
          storeId: args.storeId,
          caseId: args.caseId,
          orderId: args.orderId,
          type: "CLARIFICATION_DRAFTED",
          actor: "REZA",
          evidenceIds: input.evidenceIds,
          outcome: "DRAFT",
          resultId: requestId,
        });

        return {
          status: "OK",
          tool: args.toolName,
          readAt,
          version: nextVersion,
          evidenceRefs: input.evidenceIds,
          data: { requestId, status: "DRAFT", requestVersion: nextVersion },
        };
      }

      case "propose_recovery": {
        const input = TOOL_ARG_SCHEMAS.propose_recovery.parse(validated.data);
        const offer = await ctx.db.get(input.candidateId as Id<"offers">);
        if (!offer || offer.storeId !== args.storeId) {
          return {
            status: "ERROR",
            tool: args.toolName,
            readAt,
            evidenceRefs: [],
            errorCode: "NOT_FOUND",
            errorMessage: "Kandidat penawaran tidak ditemukan di toko ini.",
          };
        }
        const order = await ctx.db.get(args.orderId);
        if (!order || order.storeId !== args.storeId || !order.activeRevisionId) {
          return {
            status: "ERROR",
            tool: args.toolName,
            readAt,
            evidenceRefs: [],
            errorCode: "NOT_FOUND",
            errorMessage: "Order tidak ditemukan di toko ini.",
          };
        }

        const existingPlans = await ctx.db
          .query("plans")
          .withIndex("by_store_case", (q) =>
            q.eq("storeId", args.storeId).eq("caseId", args.caseId),
          )
          .collect();
        const nextVersion = existingPlans.length + 1;

        const planId = await ctx.db.insert("plans", {
          storeId: args.storeId,
          caseId: args.caseId,
          orderId: args.orderId,
          baseRevisionId: order.activeRevisionId,
          version: nextVersion,
          offerId: offer._id,
          offerVersion: offer.version,
          diff: input.diff,
          claimIds: offer.claimIds,
          snapshot: JSON.stringify({ offerId: offer._id, offerVersion: offer.version, diff: input.diff }),
          status: "PROPOSED",
          createdAt: readAt,
        });

        return {
          status: "OK",
          tool: args.toolName,
          readAt,
          version: nextVersion,
          evidenceRefs: input.evidenceIds,
          data: { planId, version: nextVersion, status: "PROPOSED" },
        };
      }
    }
  },
});
