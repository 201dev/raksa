import { mutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { canReplaceOldPo } from "../shared/domain/poSafety";
import { assertStoreScope, requireOwnerSession, sha256Hex } from "./lib/auth";
import { getServerNowMs } from "./lib/clock";
import { raksaError } from "./lib/errors";
import { withIdempotency } from "./lib/idempotency";
import { appendAuditEvent } from "./lib/audit";

export async function computeRequestDigest(req: {
  role: string;
  recipient: string;
  subject: string;
  body: string;
  requestVersion: number;
  diffSnapshot?: string;
}): Promise<string> {
  return sha256Hex(
    JSON.stringify({
      role: req.role,
      recipient: req.recipient,
      subject: req.subject,
      body: req.body,
      requestVersion: req.requestVersion,
      diffSnapshot: req.diffSnapshot ?? null,
    }),
  );
}

export async function computePlanDigest(plan: {
  offerId: string;
  offerVersion: number;
  version: number;
  snapshot: string;
}): Promise<string> {
  return sha256Hex(
    JSON.stringify({
      offerId: plan.offerId,
      offerVersion: plan.offerVersion,
      version: plan.version,
      snapshot: plan.snapshot,
    }),
  );
}

export const reviseDraft = mutation({
  args: {
    sessionToken: v.string(),
    idempotencyKey: v.string(),
    requestId: v.id("requests"),
    body: v.string(),
    recipient: v.optional(v.string()),
  },
  returns: v.object({
    requestId: v.id("requests"),
    requestVersion: v.number(),
    payloadDigest: v.string(),
  }),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const req = assertStoreScope(await ctx.db.get(args.requestId), session.storeId);
    if (!args.body.trim()) {
      throw raksaError("VALIDATION_ERROR", "Isi pesan draf tidak boleh kosong.");
    }

    const nextRecipient = args.recipient?.trim() || req.recipient;
    const reqDigest = await sha256Hex(
      JSON.stringify({ requestId: args.requestId, body: args.body.trim(), recipient: nextRecipient }),
    );

    return withIdempotency(
      ctx,
      {
        storeId: session.storeId,
        actor: `OWNER:${session.userId}`,
        operation: "approvals.reviseDraft",
        key: args.idempotencyKey,
        payloadDigest: reqDigest,
      },
      async () => {
        const now = getServerNowMs();
        const nextVersion = req.requestVersion + 1;

        await ctx.db.patch(req._id, {
          body: args.body.trim(),
          recipient: nextRecipient,
          requestVersion: nextVersion,
          status: "DRAFT",
          tokenDigest: undefined,
        });

        // Revoke any active approvals bound to previous draft versions (E05).
        const existingDecisions = await ctx.db
          .query("decisions")
          .withIndex("by_store_case", (q) =>
            q.eq("storeId", session.storeId).eq("caseId", req.caseId),
          )
          .collect();
        for (const dec of existingDecisions) {
          if (dec.requestId === req._id && dec.consumedAt === undefined) {
            await ctx.db.patch(dec._id, { expiresAt: now });
          }
        }

        const payloadDigest = await computeRequestDigest({
          role: req.role,
          recipient: nextRecipient,
          subject: req.subject,
          body: args.body.trim(),
          requestVersion: nextVersion,
          diffSnapshot: req.diffSnapshot,
        });

        await appendAuditEvent(ctx, {
          storeId: session.storeId,
          caseId: req.caseId,
          orderId: req.orderId,
          type: "DRAFT_REVISED",
          actor: "OWNER",
          actorId: session.userId,
          outcome: "DRAFT",
          payloadDigest,
          resultId: req._id,
        });

        return {
          resultId: req._id,
          result: { requestId: req._id, requestVersion: nextVersion, payloadDigest },
        };
      },
    );
  },
});

export const decide = mutation({
  args: {
    sessionToken: v.string(),
    idempotencyKey: v.string(),
    caseId: v.id("recoveryCases"),
    action: v.union(
      v.literal("APPROVE_MESSAGE"),
      v.literal("APPROVE_HOLD_REQUEST"),
      v.literal("APPROVE_CANCELLATION_REQUEST"),
      v.literal("APPROVE_PO"),
      v.literal("REJECT"),
    ),
    requestId: v.optional(v.id("requests")),
    planId: v.optional(v.id("plans")),
    expectedVersion: v.number(),
    payloadDigest: v.string(),
    outcome: v.union(v.literal("APPROVED"), v.literal("REJECTED")),
    note: v.optional(v.string()),
  },
  returns: v.object({
    decisionId: v.id("decisions"),
    outcome: v.union(v.literal("APPROVED"), v.literal("REJECTED")),
    caseState: v.string(),
  }),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const recovery = assertStoreScope(await ctx.db.get(args.caseId), session.storeId);
    const order = assertStoreScope(await ctx.db.get(recovery.orderId), session.storeId);

    const idemDigest = await sha256Hex(
      JSON.stringify({
        caseId: args.caseId,
        action: args.action,
        requestId: args.requestId ?? null,
        planId: args.planId ?? null,
        expectedVersion: args.expectedVersion,
        payloadDigest: args.payloadDigest,
        outcome: args.outcome,
      }),
    );

    return withIdempotency(
      ctx,
      {
        storeId: session.storeId,
        actor: `OWNER:${session.userId}`,
        operation: "approvals.decide",
        key: args.idempotencyKey,
        payloadDigest: idemDigest,
      },
      async () => {
        const now = getServerNowMs();
        let recipient: string | undefined;
        let nextCaseState = recovery.state;

        if (args.action === "APPROVE_PO") {
          if (!args.planId) {
            throw raksaError("VALIDATION_ERROR", "ID rencana pemulihan wajib disertakan untuk otorisasi PO.");
          }
          const plan = assertStoreScope(await ctx.db.get(args.planId), session.storeId);
          const currentDigest = await computePlanDigest(plan);
          if (plan.version !== args.expectedVersion || currentDigest !== args.payloadDigest) {
            throw raksaError(
              "STALE_PLAN",
              "Rencana atau harga penawaran sudah berubah. Tinjau ulang versi terbaru sebelum mengotorisasi PO.",
            );
          }

          if (args.outcome === "APPROVED") {
            const activePo = order.activePoId ? await ctx.db.get(order.activePoId) : null;
            if (activePo && !canReplaceOldPo(activePo.status)) {
              throw raksaError(
                "ACTIVE_PO",
                `PO lama (${activePo.number}) masih berstatus ${activePo.status}. Verifikasi pembatalannya terlebih dahulu.`,
              );
            }

            const needsBuyerConsent = plan.diff.some((d) => d.requiresBuyerConsent);
            if (needsBuyerConsent) {
              const caseDecisions = await ctx.db
                .query("decisions")
                .withIndex("by_store_case", (q) =>
                  q.eq("storeId", session.storeId).eq("caseId", recovery._id),
                )
                .collect();
              const validBuyerConsent = caseDecisions.find(
                (d) =>
                  d.actor === "BUYER" &&
                  d.action === "BUYER_CONSENT" &&
                  d.outcome === "APPROVED" &&
                  now < d.expiresAt,
              );
              if (!validBuyerConsent) {
                throw raksaError(
                  "FORBIDDEN",
                  "Persetujuan pembeli atas perubahan warna belum diterima.",
                );
              }
            }

            await ctx.db.patch(plan._id, { status: "APPROVED" });
            nextCaseState = "READY";
          } else {
            await ctx.db.patch(plan._id, { status: "STALE" });
            nextCaseState = "INVESTIGATING";
          }
        } else {
          if (!args.requestId) {
            throw raksaError("VALIDATION_ERROR", "ID draf permintaan wajib disertakan.");
          }
          const req = assertStoreScope(await ctx.db.get(args.requestId), session.storeId);
          const currentDigest = await computeRequestDigest(req);
          if (req.requestVersion !== args.expectedVersion || currentDigest !== args.payloadDigest) {
            throw raksaError(
              "STALE_PLAN",
              "Isi atau versi draf sudah berubah. Muat ulang draf terbaru sebelum menyetujui.",
            );
          }
          recipient = req.recipient;

          if (args.outcome === "APPROVED") {
            await ctx.db.patch(req._id, { status: "LINK_READY" });
            nextCaseState = "LINK_READY";
          } else {
            await ctx.db.patch(req._id, { status: "REVOKED", revokedAt: now });
            nextCaseState = "INVESTIGATING";
          }
        }

        const decisionId: Id<"decisions"> = await ctx.db.insert("decisions", {
          storeId: session.storeId,
          caseId: recovery._id,
          orderId: order._id,
          planId: args.planId,
          requestId: args.requestId,
          actor: "OWNER",
          actorId: session.userId,
          action: args.action,
          recipient,
          targetVersion: args.expectedVersion,
          payloadDigest: args.payloadDigest,
          outcome: args.outcome,
          note: args.note,
          expiresAt: now + 3_600_000,
          createdAt: now,
        });

        await ctx.db.patch(recovery._id, {
          state: nextCaseState,
          updatedAt: now,
        });

        await appendAuditEvent(ctx, {
          storeId: session.storeId,
          caseId: recovery._id,
          orderId: order._id,
          type: `OWNER_DECISION:${args.action}`,
          actor: "OWNER",
          actorId: session.userId,
          outcome: args.outcome,
          payloadDigest: args.payloadDigest,
          resultId: decisionId,
        });

        return {
          resultId: decisionId,
          result: { decisionId, outcome: args.outcome, caseState: nextCaseState },
        };
      },
    );
  },
});
