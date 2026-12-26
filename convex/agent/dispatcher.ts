import { internalMutation } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { v } from "convex/values";
import { evaluateCandidate } from "../../shared/domain/evaluator";
import type { OfferCandidate, OrderRequirements } from "../../shared/schemas/domain";
import {
  isAllowedRezaTool,
  TOOL_ARG_SCHEMAS,
  type ToolResultEnvelope,
} from "../../shared/schemas/agentTools";
import { appendAuditEvent } from "../lib/audit";
import { getServerNowMs } from "../lib/clock";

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
        const dealerId = input.dealerId as Id<"dealers">;
        const sources = await ctx.db
          .query("sources")
          .withSearchIndex("search_text", (q) =>
            q.search("rawText", input.phrase).eq("storeId", args.storeId).eq("dealerId", dealerId),
          )
          .take(10);

        const filtered = sources.filter((s) => {
          if (input.fromMs !== undefined && s.sourceTime < input.fromMs) return false;
          if (input.toMs !== undefined && s.sourceTime > input.toMs) return false;
          return true;
        });

        if (filtered.length === 0) {
          return { status: "EMPTY", tool: args.toolName, readAt, evidenceRefs: [], data: [] };
        }
        return {
          status: "OK",
          tool: args.toolName,
          readAt,
          evidenceRefs: filtered.map((s) => s._id),
          data: filtered.map((s) => ({
            sourceId: s._id,
            title: s.title,
            kind: s.kind,
            sourceTime: s.sourceTime,
            excerpt: (s.rawText ?? "").slice(0, 300),
          })),
        };
      }

      case "search_pricelist": {
        const input = TOOL_ARG_SCHEMAS.search_pricelist.parse(validated.data);
        const qLower = input.query.trim().toLowerCase();
        const dealers = await ctx.db
          .query("dealers")
          .withIndex("by_store", (q) => q.eq("storeId", args.storeId))
          .collect();
        const scopedDealers = input.dealerId
          ? dealers.filter((d) => d._id === input.dealerId)
          : dealers;

        const offers = (
          await Promise.all(
            scopedDealers.map((d) =>
              ctx.db
                .query("offers")
                .withIndex("by_store_dealer_time", (q) =>
                  q.eq("storeId", args.storeId).eq("dealerId", d._id),
                )
                .collect(),
            ),
          )
        )
          .flat()
          .filter(
            (o) =>
              o.sku.toLowerCase().includes(qLower) || o.productName.toLowerCase().includes(qLower),
          );

        if (offers.length === 0) {
          return { status: "EMPTY", tool: args.toolName, readAt, evidenceRefs: [], data: [] };
        }
        return {
          status: "OK",
          tool: args.toolName,
          readAt,
          evidenceRefs: offers.map((o) => o._id),
          data: offers.map((o) => ({
            offerId: o._id,
            dealerId: o.dealerId,
            sku: o.sku,
            productName: o.productName,
            availabilityStatus: o.availabilityStatus,
            version: o.version,
            costUnit: o.costUnit,
            costShipping: o.costShipping,
            costLicense: o.costLicense,
            costOther: o.costOther,
            readyAt: o.readyAt,
            priceExpiresAt: o.priceExpiresAt,
          })),
        };
      }

      case "lookup_product_spec": {
        const input = TOOL_ARG_SCHEMAS.lookup_product_spec.parse(validated.data);
        const claims = await ctx.db
          .query("claims")
          .withIndex("by_store_sku", (q) =>
            q.eq("storeId", args.storeId).eq("skuScope", input.exactCode.trim()),
          )
          .collect();

        if (claims.length === 0) {
          return { status: "EMPTY", tool: args.toolName, readAt, evidenceRefs: [], data: [] };
        }
        return {
          status: "OK",
          tool: args.toolName,
          readAt,
          evidenceRefs: claims.map((c) => c._id),
          data: claims.map((c) => ({
            claimId: c._id,
            field: c.field,
            value: c.value,
            locator: c.locator,
            status: c.status,
          })),
        };
      }

      case "get_previous_invoice": {
        const input = TOOL_ARG_SCHEMAS.get_previous_invoice.parse(validated.data);
        const dealerId = input.dealerId as Id<"dealers">;
        const invoices = await ctx.db
          .query("sources")
          .withIndex("by_store_dealer_time", (q) =>
            q.eq("storeId", args.storeId).eq("dealerId", dealerId),
          )
          .collect();

        const refLower = input.productRef.trim().toLowerCase();
        const matches = invoices.filter(
          (s) =>
            s.kind === "INVOICE" &&
            ((s.rawText ?? "").toLowerCase().includes(refLower) ||
              s.title.toLowerCase().includes(refLower)),
        );

        if (matches.length === 0) {
          return { status: "EMPTY", tool: args.toolName, readAt, evidenceRefs: [], data: [] };
        }
        return {
          status: "OK",
          tool: args.toolName,
          readAt,
          evidenceRefs: matches.map((m) => m._id),
          data: matches.map((m) => ({
            sourceId: m._id,
            title: m.title,
            sourceTime: m.sourceTime,
            excerpt: (m.rawText ?? "").slice(0, 300),
          })),
        };
      }

      case "compare_evidence": {
        const input = TOOL_ARG_SCHEMAS.compare_evidence.parse(validated.data);
        const loaded = (
          await Promise.all(input.claimIds.map((id) => ctx.db.get(id as Id<"claims">)))
        ).filter((c): c is NonNullable<typeof c> => Boolean(c && c.storeId === args.storeId));

        if (loaded.length === 0) {
          return { status: "EMPTY", tool: args.toolName, readAt, evidenceRefs: [], data: [] };
        }
        const distinctValues = Array.from(new Set(loaded.map((c) => c.value.trim().toLowerCase())));
        return {
          status: "OK",
          tool: args.toolName,
          readAt,
          evidenceRefs: loaded.map((c) => c._id),
          data: {
            field: input.field,
            skuScope: input.skuScope,
            hasConflict: distinctValues.length > 1,
            claims: loaded.map((c) => ({
              claimId: c._id,
              value: c.value,
              locator: c.locator,
              validUntil: c.validUntil ?? null,
              status: c.status,
            })),
          },
        };
      }

      case "evaluate_offer": {
        const input = TOOL_ARG_SCHEMAS.evaluate_offer.parse(validated.data);
        const offer = await ctx.db.get(input.offerId as Id<"offers">);
        if (!offer || offer.storeId !== args.storeId) {
          return {
            status: "ERROR",
            tool: args.toolName,
            readAt,
            evidenceRefs: [],
            errorCode: "NOT_FOUND",
            errorMessage: "Penawaran tidak ditemukan di toko ini.",
          };
        }
        if (offer.version !== input.offerVersion) {
          return {
            status: "ERROR",
            tool: args.toolName,
            readAt,
            version: offer.version,
            evidenceRefs: [offer._id],
            errorCode: "VERSION_MISMATCH",
            errorMessage: "Versi penawaran sudah berubah di server.",
          };
        }

        const order = await ctx.db.get(args.orderId);
        const revision = order?.activeRevisionId ? await ctx.db.get(order.activeRevisionId) : null;
        if (!order || order.storeId !== args.storeId || !revision) {
          return {
            status: "ERROR",
            tool: args.toolName,
            readAt,
            evidenceRefs: [],
            errorCode: "NOT_FOUND",
            errorMessage: "Order atau revisi aktif tidak ditemukan.",
          };
        }

        const payments = await ctx.db
          .query("payments")
          .withIndex("by_store_order", (q) =>
            q.eq("storeId", args.storeId).eq("orderId", order._id),
          )
          .collect();
        const totalDeposit = payments.reduce((sum, p) => sum + p.amount, 0);

        const holds = await ctx.db
          .query("holds")
          .withIndex("by_store_order", (q) =>
            q.eq("storeId", args.storeId).eq("orderId", order._id),
          )
          .collect();
        const matchingHold =
          holds.find((h) => h.offerId === offer._id || (h.dealerId === offer.dealerId && h.sku === offer.sku)) ??
          null;

        const req: OrderRequirements = {
          orderId: order._id,
          terms: {
            price: revision.price,
            deposit: totalDeposit,
            minimumBps: revision.minimumBps,
          },
          deadlineExclusive: revision.deadlineExclusive,
          minRamGb: revision.requirements.minRamGb,
          officeLicense: revision.requirements.officeLicense,
          warrantyType: revision.requirements.warrantyType,
          color: revision.requirements.color,
          negotiableWithConsent: revision.negotiableWithConsent,
        };

        const candidate: OfferCandidate = {
          id: offer._id,
          dealerId: offer.dealerId,
          sku: offer.sku,
          availabilityStatus: offer.availabilityStatus,
          quantity: offer.quantity,
          cost: {
            unit: offer.costUnit,
            shipping: offer.costShipping,
            license: offer.costLicense,
            other: offer.costOther,
          },
          ramGb: offer.ramGb ?? null,
          officeLicense: offer.officeLicense ?? null,
          warrantyType: offer.warrantyType ?? null,
          color: offer.color ?? null,
          readyAt: offer.readyAt,
          priceExpiresAt: offer.priceExpiresAt,
          hasConflict: false,
          hasAmbiguousSku: false,
          hold: matchingHold
            ? {
                holdId: matchingHold._id,
                dealerId: matchingHold.dealerId,
                orderId: matchingHold.orderId,
                sku: matchingHold.sku,
                ref: matchingHold.ref,
                quantity: matchingHold.quantity,
                expiresAt: matchingHold.expiresAt,
                status: matchingHold.status,
              }
            : null,
        };

        const evaluation = evaluateCandidate(req, candidate, readAt);
        return {
          status: "OK",
          tool: args.toolName,
          readAt,
          version: offer.version,
          evidenceRefs: [offer._id, ...offer.claimIds],
          data: evaluation,
        };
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
