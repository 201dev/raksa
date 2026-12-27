import { mutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { canReplaceOldPo } from "../shared/domain/poSafety";
import { assertStoreScope, requireOwnerSession, sha256Hex } from "./lib/auth";
import { getServerNowMs } from "./lib/clock";
import { raksaError } from "./lib/errors";
import { withIdempotency } from "./lib/idempotency";
import { appendAuditEvent } from "./lib/audit";

import { computeRequestDigest, computePlanDigest, consentValid, planReady } from "./lib/decisions";
export { computeRequestDigest, computePlanDigest };
import { createEvent, type WorkflowId } from "@convex-dev/workflow";
import { components } from "./_generated/api";
import { signalGate } from "./lib/gates";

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
        if (
          !["DRAFT", "LINK_READY"].includes(req.status) ||
          req.expiresAt <= now ||
          ((req.role === "BUYER" || req.offerId) && nextRecipient !== req.recipient)
        )
          throw raksaError("STALE_PLAN", "Permintaan sudah ditutup atau penerima terkait berubah.");
        const recovery = assertStoreScope(await ctx.db.get(req.caseId), session.storeId);
        if (recovery.workflowId && (recovery.pendingRequestId !== req._id || !recovery.waitEventId))
          throw raksaError("STALE_PLAN", "Gerbang draf tidak aktif.");
        if (req.role === "DEALER") {
          const dealerId = ctx.db.normalizeId("dealers", nextRecipient);
          if (!dealerId || (await ctx.db.get(dealerId))?.storeId !== session.storeId)
            throw raksaError("VALIDATION_ERROR", "Penerima bukan dealer toko ini.");
        }
        if (req.status === "LINK_READY")
          await ctx.db.patch(recovery._id, { state: "WAIT_OWNER", nextActor: "OWNER", updatedAt: now });
        const nextVersion = req.requestVersion + 1;

        await ctx.db.patch(req._id, {
          body: args.body.trim(),
          recipient: nextRecipient,
          requestVersion: nextVersion,
          status: "DRAFT",
          tokenDigest: undefined,
          waitEventId: undefined,
        });

        // Revoke any active approvals bound to previous draft versions (E05).
        const existingDecisions = await ctx.db
          .query("decisions")
          .withIndex("by_store_case", (q) => q.eq("storeId", session.storeId).eq("caseId", req.caseId))
          .collect();
        for (const dec of existingDecisions) {
          if (dec.requestId === req._id && dec.consumedAt === undefined) {
            await ctx.db.patch(dec._id, { expiresAt: now });
          }
        }

        const payloadDigest = await computeRequestDigest({
          role: req.role,
          offerId: req.offerId,
          offerVersion: req.offerVersion,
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
        if (
          order.activeRevisionId !== recovery.baseRevisionId ||
          (order.activeCaseId && order.activeCaseId !== recovery._id) ||
          (recovery.workflowId &&
            (recovery.state !== "WAIT_OWNER" ||
              !recovery.waitEventId ||
              recovery.pendingRequestId !== args.requestId ||
              recovery.pendingPlanId !== args.planId))
        )
          throw raksaError("STALE_PLAN", "Gerbang keputusan sudah berubah.");
        if (args.action === "REJECT" && args.outcome !== "REJECTED")
          throw raksaError("VALIDATION_ERROR", "Keputusan tidak konsisten.");
        let recipient: string | undefined;
        let nextCaseState = recovery.state;

        if (args.action === "APPROVE_PO") {
          if (!args.planId || args.requestId) {
            throw raksaError("VALIDATION_ERROR", "ID rencana pemulihan wajib disertakan untuk otorisasi PO.");
          }
          const plan = assertStoreScope(await ctx.db.get(args.planId), session.storeId);
          const currentDigest = await computePlanDigest(plan);
          if (
            plan.status !== "PROPOSED" ||
            plan.caseId !== recovery._id ||
            plan.orderId !== order._id ||
            plan.baseRevisionId !== order.activeRevisionId ||
            plan.version !== args.expectedVersion ||
            currentDigest !== args.payloadDigest
          ) {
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

            if (!(await consentValid(ctx, plan, now)))
              throw raksaError("FORBIDDEN", "Persetujuan pembeli atas perubahan ini belum diterima.");
            if (!(await planReady(ctx, plan, order, now)))
              throw raksaError("STALE_PLAN", "Bukti, reservasi atau revisi berubah.");
            await ctx.db.patch(plan._id, { status: "APPROVED" });
            nextCaseState = "READY";
          } else {
            await ctx.db.patch(plan._id, { status: "STALE" });
            nextCaseState = "INVESTIGATING";
          }
        } else {
          if (!args.requestId || args.planId) {
            throw raksaError("VALIDATION_ERROR", "ID draf permintaan wajib disertakan.");
          }
          const req = assertStoreScope(await ctx.db.get(args.requestId), session.storeId);
          const currentDigest = await computeRequestDigest(req);
          if (
            req.caseId !== recovery._id ||
            req.orderId !== order._id ||
            req.status !== "DRAFT" ||
            req.expiresAt <= now ||
            (req.role === "BUYER" && args.action !== "APPROVE_MESSAGE") ||
            req.requestVersion !== args.expectedVersion ||
            currentDigest !== args.payloadDigest
          ) {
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

        await signalGate(ctx, recovery, "OWNER");
        let waitEventId;
        if (nextCaseState === "LINK_READY" && recovery.workflowId && args.requestId) {
          waitEventId = await createEvent(ctx, components.workflow, {
            workflowId: recovery.workflowId as WorkflowId,
            name: "request_reply",
          });
          await ctx.db.patch(args.requestId, { waitEventId });
        }
        await ctx.db.patch(recovery._id, {
          waitEventId,
          pendingRequestId: nextCaseState === "LINK_READY" ? args.requestId : undefined,
          pendingPlanId: nextCaseState === "READY" ? args.planId : undefined,
          nextActor: nextCaseState === "LINK_READY" ? "OWNER" : "REZA",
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
