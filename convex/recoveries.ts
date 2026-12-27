import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { components, internal } from "./_generated/api";
import { v } from "convex/values";
import { createEvent, sendEvent, start, type EventId, type WorkflowId } from "@convex-dev/workflow";
import { canReplaceOldPo } from "../shared/domain/poSafety";
import { assertStoreScope, requireOwnerSession, sha256Hex } from "./lib/auth";
import { getServerNowMs } from "./lib/clock";
import { raksaError } from "./lib/errors";
import { withIdempotency } from "./lib/idempotency";
import { appendAuditEvent } from "./lib/audit";

export const DEFAULT_INFERENCE_BUDGET = 10;

export const startRecovery = mutation({
  args: {
    sessionToken: v.string(),
    idempotencyKey: v.string(),
    orderId: v.id("orders"),
    goal: v.string(),
    stepBudget: v.optional(v.number()),
  },
  returns: v.object({
    caseId: v.id("recoveryCases"),
    workflowId: v.string(),
  }),
  handler: async (ctx, args): Promise<{ caseId: Id<"recoveryCases">; workflowId: string }> => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const order = assertStoreScope(await ctx.db.get(args.orderId), session.storeId);
    if (!order.activeRevisionId) {
      throw raksaError("NOT_FOUND", "Revisi aktif pesanan tidak ditemukan.");
    }
    if (!args.goal.trim()) {
      throw raksaError("VALIDATION_ERROR", "Tuliskan tujuan pemulihan pesanan terlebih dahulu.");
    }

    const digest = await sha256Hex(
      JSON.stringify({ orderId: args.orderId, goal: args.goal.trim() }),
    );

    return withIdempotency(
      ctx,
      {
        storeId: session.storeId,
        actor: `OWNER:${session.userId}`,
        operation: "recoveries.start",
        key: args.idempotencyKey,
        payloadDigest: digest,
      },
      async () => {
        if (order.activeCaseId) {
          const activeCase = await ctx.db.get(order.activeCaseId);
          if (activeCase && activeCase.state !== "ISSUED") {
            throw raksaError(
              "VALIDATION_ERROR",
              "Pesanan ini masih memiliki pemulihan aktif. Selesaikan atau tinjau kasus yang berjalan.",
            );
          }
        }

        const now = getServerNowMs();
        const caseId = await ctx.db.insert("recoveryCases", {
          storeId: session.storeId,
          orderId: order._id,
          baseRevisionId: order.activeRevisionId!,
          goal: args.goal.trim(),
          state: "INVESTIGATING",
          stepsUsed: 0,
          stepBudget: Math.min(Math.max(args.stepBudget ?? DEFAULT_INFERENCE_BUDGET, 1), 12),
          nextActor: "REZA",
          createdAt: now,
          updatedAt: now,
        });

        const workflowId: string = await start(
          ctx,
          internal.workflows.recoverOrder.recoverOrder,
          {
            storeId: session.storeId,
            caseId,
            orderId: order._id,
          },
          { startAsync: true },
        );

        await ctx.db.patch(caseId, { workflowId });
        await ctx.db.patch(order._id, {
          activeCaseId: caseId,
          rowVersion: order.rowVersion + 1,
          updatedAt: now,
        });

        await appendAuditEvent(ctx, {
          storeId: session.storeId,
          caseId,
          orderId: order._id,
          type: "RECOVERY_STARTED",
          actor: "OWNER",
          actorId: session.userId,
          outcome: "INVESTIGATING",
          resultId: caseId,
        });

        return {
          resultId: caseId,
          result: { caseId, workflowId },
        };
      },
    );
  },
});

export const get = query({
  args: {
    sessionToken: v.string(),
    caseId: v.id("recoveryCases"),
  },
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const recovery = assertStoreScope(await ctx.db.get(args.caseId), session.storeId);
    const order = assertStoreScope(await ctx.db.get(recovery.orderId), session.storeId);
    const activePo = order.activePoId ? await ctx.db.get(order.activePoId) : null;

    const [runs, requests, plans, timeline] = await Promise.all([
      ctx.db
        .query("agentRuns")
        .withIndex("by_store_case", (q) =>
          q.eq("storeId", session.storeId).eq("caseId", recovery._id),
        )
        .collect(),
      ctx.db
        .query("requests")
        .withIndex("by_store_case", (q) =>
          q.eq("storeId", session.storeId).eq("caseId", recovery._id),
        )
        .collect(),
      ctx.db
        .query("plans")
        .withIndex("by_store_case", (q) =>
          q.eq("storeId", session.storeId).eq("caseId", recovery._id),
        )
        .collect(),
      ctx.db
        .query("auditEvents")
        .withIndex("by_store_case_sequence", (q) =>
          q.eq("storeId", session.storeId).eq("caseId", recovery._id),
        )
        .collect(),
    ]);

    const poReplacementAllowed = canReplaceOldPo(activePo?.status);
    const hasDraftRequest = requests.some((r) => r.status === "DRAFT");
    const hasLinkReadyRequest = requests.some((r) => r.status === "LINK_READY");
    const latestProposedPlan = plans.find((p) => p.status === "PROPOSED") ?? null;
    const latestOffer = latestProposedPlan ? await ctx.db.get(latestProposedPlan.offerId) : null;
    const offerReadyForPo = Boolean(
      latestProposedPlan &&
        latestOffer &&
        !latestOffer.pendingIngestion &&
        latestOffer.version === latestProposedPlan.offerVersion,
    );

    const allowedActions = {
      canApproveDraft: hasDraftRequest,
      canActivateLink: hasLinkReadyRequest,
      canVerifyCancellation: Boolean(activePo && !poReplacementAllowed),
      canAuthorizePo: Boolean(poReplacementAllowed && offerReadyForPo),
    };

    const metrics = {
      totalRuns: runs.length,
      totalTokens: runs.reduce((s, r) => s + (r.totalTokens ?? 0), 0),
      totalEstimatedCostIdr: runs.reduce((s, r) => s + (r.estimatedCostIdr ?? 0), 0),
      avgLatencyMs:
        runs.length > 0
          ? Math.round(runs.reduce((s, r) => s + r.latencyMs, 0) / runs.length)
          : 0,
    };

    // Strip tokenDigest from owner projection DTO.
    const safeRequests = requests.map(({ tokenDigest: _ignored, ...rest }) => rest);

    return {
      recovery,
      orderRowVersion: order.rowVersion,
      activePoStatus: activePo?.status ?? null,
      allowedActions,
      metrics,
      runs,
      requests: safeRequests,
      plans,
      timeline,
    };
  },
});

export const loadCaseContext = internalQuery({
  args: {
    storeId: v.id("stores"),
    caseId: v.id("recoveryCases"),
    orderId: v.id("orders"),
  },
  handler: async (ctx, args) => {
    const recovery = await ctx.db.get(args.caseId);
    const order = await ctx.db.get(args.orderId);
    if (!recovery || !order || recovery.storeId !== args.storeId || order.storeId !== args.storeId) {
      return null;
    }

    const revision = order.activeRevisionId ? await ctx.db.get(order.activeRevisionId) : null;
    const dealers = await ctx.db
      .query("dealers")
      .withIndex("by_store", (q) => q.eq("storeId", args.storeId))
      .collect();
    const offers = (
      await Promise.all(
        dealers.map((d) =>
          ctx.db
            .query("offers")
            .withIndex("by_store_dealer_time", (q) =>
              q.eq("storeId", args.storeId).eq("dealerId", d._id),
            )
            .collect(),
        ),
      )
    ).flat();
    const holds = await ctx.db
      .query("holds")
      .withIndex("by_store_order", (q) =>
        q.eq("storeId", args.storeId).eq("orderId", order._id),
      )
      .collect();
    const requests = await ctx.db
      .query("requests")
      .withIndex("by_store_case", (q) =>
        q.eq("storeId", args.storeId).eq("caseId", recovery._id),
      )
      .collect();

    return {
      recovery,
      order,
      revision,
      dealers: dealers.map((d) => ({ _id: d._id, code: d.code, name: d.name })),
      offers: offers.map((o) => ({
        _id: o._id,
        dealerId: o.dealerId,
        sku: o.sku,
        productName: o.productName,
        availabilityStatus: o.availabilityStatus,
        version: o.version,
        costUnit: o.costUnit,
        costShipping: o.costShipping,
        costLicense: o.costLicense,
        costOther: o.costOther,
        color: o.color ?? null,
        officeLicense: o.officeLicense ?? null,
      })),
      holds: holds.map((h) => ({
        _id: h._id,
        dealerId: h.dealerId,
        sku: h.sku,
        ref: h.ref,
        status: h.status,
        expiresAt: h.expiresAt,
      })),
      requests: requests.map((r) => ({
        _id: r._id,
        role: r.role,
        status: r.status,
        subject: r.subject,
      })),
      nowMs: getServerNowMs(),
    };
  },
});

export const openWaitGate = internalMutation({
  args: {
    storeId: v.id("stores"),
    caseId: v.id("recoveryCases"),
    orderId: v.id("orders"),
    workflowId: v.string(),
    gateName: v.string(),
    state: v.union(v.literal("WAIT_OWNER"), v.literal("LINK_READY"), v.literal("WAIT_REPLY")),
    nextActor: v.union(v.literal("OWNER"), v.literal("DEALER"), v.literal("BUYER")),
    reason: v.string(),
    checkpoint: v.string(),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const eventId = await createEvent(ctx, components.workflow, {
      name: args.gateName,
      workflowId: args.workflowId as WorkflowId,
    });

    await ctx.db.patch(args.caseId, {
      state: args.state,
      nextActor: args.nextActor,
      reason: args.reason,
      checkpoint: args.checkpoint,
      waitEventId: eventId,
      updatedAt: getServerNowMs(),
    });

    await appendAuditEvent(ctx, {
      storeId: args.storeId,
      caseId: args.caseId,
      orderId: args.orderId,
      type: `GATE_OPENED:${args.state}`,
      actor: "REZA",
      outcome: args.state,
      meta: JSON.stringify({ gateName: args.gateName, reason: args.reason }),
    });

    return eventId;
  },
});

export const signalWaitGate = internalMutation({
  args: {
    storeId: v.id("stores"),
    caseId: v.id("recoveryCases"),
    orderId: v.id("orders"),
    actor: v.string(),
    payloadJson: v.string(),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const recovery = await ctx.db.get(args.caseId);
    if (!recovery || recovery.storeId !== args.storeId || !recovery.waitEventId) {
      return false;
    }

    const eventId = recovery.waitEventId as EventId;
    await ctx.db.patch(args.caseId, {
      waitEventId: undefined,
      state: "INVESTIGATING",
      nextActor: "REZA",
      updatedAt: getServerNowMs(),
    });

    await sendEvent(ctx, components.workflow, {
      id: eventId,
      value: args.payloadJson,
    });

    await appendAuditEvent(ctx, {
      storeId: args.storeId,
      caseId: args.caseId,
      orderId: args.orderId,
      type: "GATE_SIGNALED",
      actor: args.actor,
      outcome: "RESUMED",
    });

    return true;
  },
});

export const updateCaseState = internalMutation({
  args: {
    storeId: v.id("stores"),
    caseId: v.id("recoveryCases"),
    state: v.union(
      v.literal("INVESTIGATING"),
      v.literal("WAIT_OWNER"),
      v.literal("LINK_READY"),
      v.literal("WAIT_REPLY"),
      v.literal("READY"),
      v.literal("ISSUED"),
      v.literal("ESCALATED"),
    ),
    stepsUsed: v.number(),
    reason: v.optional(v.string()),
    checkpoint: v.optional(v.string()),
    nextActor: v.optional(
      v.union(v.literal("OWNER"), v.literal("DEALER"), v.literal("BUYER"), v.literal("REZA")),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const recovery = await ctx.db.get(args.caseId);
    if (!recovery || recovery.storeId !== args.storeId) return null;

    await ctx.db.patch(args.caseId, {
      state: args.state,
      stepsUsed: args.stepsUsed,
      reason: args.reason,
      checkpoint: args.checkpoint,
      nextActor: args.nextActor,
      updatedAt: getServerNowMs(),
    });
    return null;
  },
});
