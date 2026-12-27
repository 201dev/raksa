import { internalMutation } from "../_generated/server";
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
import { runDraftClarification, runProposeRecovery } from "./tools/proposalTools";

export const dispatchTool = internalMutation({
  args: {
    storeId: v.id("stores"),
    caseId: v.id("recoveryCases"),
    orderId: v.id("orders"),
    baseRevision: v.number(),
    toolName: v.string(),
    rawArgsJson: v.string(),
    expectedOffers: v.optional(v.array(v.object({ id: v.id("offers"), version: v.number() }))),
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
        errorMessage: validated.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      };
    }

    if (args.toolName === "draft_clarification" || args.toolName === "propose_recovery") {
      const recovery = await ctx.db.get(args.caseId);
      const order = await ctx.db.get(args.orderId);
      const revision = order?.activeRevisionId && (await ctx.db.get(order.activeRevisionId));
      const stale: ToolResultEnvelope = {
        status: "ERROR",
        tool: args.toolName,
        readAt,
        evidenceRefs: [],
        errorCode: "VERSION_MISMATCH",
        errorMessage: "Konteks berubah, periksa ulang.",
      };
      if (
        !recovery ||
        recovery.storeId !== args.storeId ||
        recovery.orderId !== args.orderId ||
        recovery.state !== "INVESTIGATING" ||
        !revision ||
        revision.storeId !== args.storeId ||
        revision._id !== recovery.baseRevisionId ||
        revision.version !== args.baseRevision
      )
        return stale;
      for (const ref of args.expectedOffers ?? []) {
        const offer = await ctx.db.get(ref.id);
        if (!offer || offer.storeId !== args.storeId || offer.version !== ref.version) return stale;
      }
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
        return runDraftClarification(
          ctx,
          args.storeId,
          args.caseId,
          args.orderId,
          args.baseRevision,
          readAt,
          input,
        );
      }

      case "propose_recovery": {
        const input = TOOL_ARG_SCHEMAS.propose_recovery.parse(validated.data);
        return runProposeRecovery(
          ctx,
          args.storeId,
          args.caseId,
          args.orderId,
          args.baseRevision,
          readAt,
          input,
        );
      }
    }
  },
});
