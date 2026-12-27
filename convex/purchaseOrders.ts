import { mutation } from "./_generated/server";
import { v } from "convex/values";
import { assertStoreScope, requireOwnerSession, sha256Hex } from "./lib/auth";
import { getServerNowMs } from "./lib/clock";
import { raksaError } from "./lib/errors";
import { withIdempotency } from "./lib/idempotency";
import { appendAuditEvent } from "./lib/audit";

export const verifyCancellation = mutation({
  args: {
    sessionToken: v.string(),
    idempotencyKey: v.string(),
    poId: v.id("purchaseOrders"),
    expectedPoNumber: v.string(),
    evidenceId: v.id("claims"),
    unitAlreadyShipped: v.boolean(),
    note: v.optional(v.string()),
  },
  returns: v.object({
    poId: v.id("purchaseOrders"),
    status: v.string(),
    escalated: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const po = assertStoreScope(await ctx.db.get(args.poId), session.storeId);
    const evidence = assertStoreScope(await ctx.db.get(args.evidenceId), session.storeId);

    if (po.number.trim() !== args.expectedPoNumber.trim()) {
      throw raksaError(
        "VALIDATION_ERROR",
        `Bukti pembatalan tidak cocok dengan nomor PO (${po.number}).`,
      );
    }

    const digest = await sha256Hex(
      JSON.stringify({
        poId: args.poId,
        expectedPoNumber: args.expectedPoNumber.trim(),
        evidenceId: args.evidenceId,
        unitAlreadyShipped: args.unitAlreadyShipped,
      }),
    );

    return withIdempotency(
      ctx,
      {
        storeId: session.storeId,
        actor: `OWNER:${session.userId}`,
        operation: "purchaseOrders.verifyCancellation",
        key: args.idempotencyKey,
        payloadDigest: digest,
      },
      async () => {
        const now = getServerNowMs();

        if (args.unitAlreadyShipped) {
          const order = await ctx.db.get(po.orderId);
          if (order?.activeCaseId) {
            await ctx.db.patch(order.activeCaseId, {
              state: "ESCALATED",
              reason: `Unit untuk ${po.number} sudah dikirim dealer lama; tidak dapat menerbitkan PO pengganti.`,
              nextActor: "OWNER",
              updatedAt: now,
            });
          }
          await appendAuditEvent(ctx, {
            storeId: session.storeId,
            orderId: po.orderId,
            caseId: order?.activeCaseId,
            type: "PO_CANCELLATION_BLOCKED_SHIPPED",
            actor: "OWNER",
            actorId: session.userId,
            evidenceIds: [evidence._id],
            outcome: "ESCALATED",
            resultId: po._id,
          });
          return {
            resultId: po._id,
            result: { poId: po._id, status: po.status, escalated: true },
          };
        }

        await ctx.db.patch(po._id, {
          status: "CANCELLED",
          cancellationEvidenceId: evidence._id,
          updatedAt: now,
        });

        await appendAuditEvent(ctx, {
          storeId: session.storeId,
          orderId: po.orderId,
          type: "PO_CANCELLATION_VERIFIED",
          actor: "OWNER",
          actorId: session.userId,
          evidenceIds: [evidence._id],
          outcome: "CANCELLED",
          payloadDigest: digest,
          resultId: po._id,
          meta: args.note,
        });

        return {
          resultId: po._id,
          result: { poId: po._id, status: "CANCELLED", escalated: false },
        };
      },
    );
  },
});

export const recordStatus = mutation({
  args: {
    sessionToken: v.string(),
    idempotencyKey: v.string(),
    poId: v.id("purchaseOrders"),
    status: v.union(
      v.literal("SENT"),
      v.literal("ACKNOWLEDGED"),
      v.literal("CANCEL_PENDING"),
      v.literal("UNKNOWN"),
    ),
    note: v.optional(v.string()),
  },
  returns: v.object({
    poId: v.id("purchaseOrders"),
    number: v.string(),
    status: v.string(),
  }),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const po = assertStoreScope(await ctx.db.get(args.poId), session.storeId);

    if (po.status === "CANCELLED" || po.status === "DISCARDED") {
      throw raksaError(
        "VALIDATION_ERROR",
        `PO ${po.number} sudah berstatus ${po.status} dan tidak dapat diubah status pengirimannya.`,
      );
    }

    const digest = await sha256Hex(
      JSON.stringify({ poId: args.poId, status: args.status, note: args.note ?? null }),
    );

    return withIdempotency(
      ctx,
      {
        storeId: session.storeId,
        actor: `OWNER:${session.userId}`,
        operation: "purchaseOrders.recordStatus",
        key: args.idempotencyKey,
        payloadDigest: digest,
      },
      async () => {
        const now = getServerNowMs();
        await ctx.db.patch(po._id, {
          status: args.status,
          updatedAt: now,
        });

        await appendAuditEvent(ctx, {
          storeId: session.storeId,
          orderId: po.orderId,
          type: `PO_STATUS_RECORDED:${args.status}`,
          actor: "OWNER",
          actorId: session.userId,
          outcome: args.status,
          payloadDigest: digest,
          resultId: po._id,
          meta: args.note,
        });

        return {
          resultId: po._id,
          result: { poId: po._id, number: po.number, status: args.status },
        };
      },
    );
  },
});
