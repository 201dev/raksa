import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { evaluateCurrent } from "./lib/candidates";
import { computePlanDigest, consentValid, sameDiff } from "./lib/decisions";
import { budget } from "../shared/domain/margin";
import { canReplaceOldPo } from "../shared/domain/poSafety";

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

    const linkedOffer = assertStoreScope(await ctx.db.get(po.offerId), session.storeId);
    const src = assertStoreScope(await ctx.db.get(evidence.sourceId), session.storeId);
    if (
      src.dealerId !== linkedOffer.dealerId ||
      evidence.dealerId !== linkedOffer.dealerId ||
      evidence.field !== "po_cancellation" ||
      evidence.status !== "ACTIVE" ||
      src.status !== "PARSED" ||
      (evidence.validUntil !== undefined && evidence.validUntil <= getServerNowMs()) ||
      evidence.value.trim() !== po.number
    )
      throw raksaError("VALIDATION_ERROR", "Bukti pembatalan dealer tidak cocok dengan PO.");
    if (po.number.trim() !== args.expectedPoNumber.trim()) {
      throw raksaError("VALIDATION_ERROR", `Bukti pembatalan tidak cocok dengan nomor PO (${po.number}).`);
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

export const issue = internalMutation({
  args: {
    storeId: v.id("stores"),
    caseId: v.id("recoveryCases"),
    planId: v.id("plans"),
    decisionId: v.id("decisions"),
    expectedVersion: v.number(),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    const now = getServerNowMs();
    const idemDigest = await sha256Hex(
      JSON.stringify({
        storeId: args.storeId,
        caseId: args.caseId,
        planId: args.planId,
        decisionId: args.decisionId,
        expectedVersion: args.expectedVersion,
      }),
    );

    // 1. Check idempotency key first (E11)
    const existingIdem = await ctx.db
      .query("idempotencyKeys")
      .withIndex("by_store_actor_operation_key", (q) =>
        q
          .eq("storeId", args.storeId)
          .eq("actor", "SYSTEM:PO_ISSUER")
          .eq("operation", "purchaseOrders.issue")
          .eq("key", args.idempotencyKey),
      )
      .first();

    if (existingIdem) {
      if (existingIdem.payloadDigest !== idemDigest) {
        throw raksaError(
          "IDEMPOTENCY_CONFLICT",
          "Kunci penerbitan PO yang sama dipakai dengan rencana berbeda.",
        );
      }
      return JSON.parse(existingIdem.resultJson);
    }

    const rejectWithAudit = async (
      code: "STALE_PLAN" | "EXPIRED" | "ACTIVE_PO" | "INGESTING_PENDING" | "FORBIDDEN",
      reasons: string[],
      orderId?: Id<"orders">,
      currentVersion?: number,
    ) => {
      await appendAuditEvent(ctx, {
        storeId: args.storeId,
        caseId: args.caseId,
        orderId,
        type: `PO_ISSUE_BLOCKED:${code}`,
        actor: "SYSTEM",
        outcome: code,
        payloadDigest: idemDigest,
        meta: JSON.stringify({ reasons }),
      });
      return {
        ok: false as const,
        code,
        caseId: args.caseId,
        currentVersion,
        action: "RECHECK" as const,
        reasons,
      };
    };

    // 2. Load all authoritative records in one single Convex transaction
    const store = await ctx.db.get(args.storeId);
    const recovery = await ctx.db.get(args.caseId);
    const plan = await ctx.db.get(args.planId);
    const decision = await ctx.db.get(args.decisionId);

    if (
      !store ||
      !recovery ||
      !plan ||
      !decision ||
      recovery.storeId !== args.storeId ||
      plan.storeId !== args.storeId ||
      decision.storeId !== args.storeId
    ) {
      return rejectWithAudit("FORBIDDEN", ["NOT_FOUND"]);
    }

    const order = await ctx.db.get(recovery.orderId);
    const activeRevision = order?.activeRevisionId ? await ctx.db.get(order.activeRevisionId) : null;
    const offer = await ctx.db.get(plan.offerId);
    const dealer = offer ? await ctx.db.get(offer.dealerId) : null;

    if (!order || !activeRevision || !offer || !dealer || order.storeId !== args.storeId) {
      return rejectWithAudit("FORBIDDEN", ["NOT_FOUND"], order?._id);
    }

    // 3. Guard against duplicate PO for same plan (parallel different-key calls)
    const existingPoForPlan = await ctx.db
      .query("purchaseOrders")
      .withIndex("by_store_plan", (q) => q.eq("storeId", args.storeId).eq("planId", plan._id))
      .first();
    if (existingPoForPlan) {
      return rejectWithAudit("ACTIVE_PO", ["PLAN_ALREADY_ISSUED"], order._id, order.rowVersion);
    }

    if (
      order.activeCaseId !== recovery._id ||
      recovery.state !== "READY" ||
      recovery.baseRevisionId !== activeRevision._id ||
      activeRevision.orderId !== order._id ||
      activeRevision.storeId !== args.storeId ||
      plan.baseRevisionId !== activeRevision._id ||
      plan.orderId !== order._id ||
      plan.caseId !== recovery._id ||
      plan.status !== "APPROVED" ||
      offer.storeId !== args.storeId ||
      dealer.storeId !== args.storeId ||
      decision.caseId !== recovery._id ||
      decision.orderId !== order._id ||
      decision.targetVersion !== plan.version ||
      decision.payloadDigest !== (await computePlanDigest(plan))
    ) {
      return rejectWithAudit("STALE_PLAN", ["AUTHORIZATION_CHANGED"], order._id);
    }

    // 4. Version, ingestion, and old PO safety checks
    if (offer.pendingIngestion) {
      return rejectWithAudit("INGESTING_PENDING", ["OFFER_INGESTING"], order._id, order.rowVersion);
    }
    if (order.rowVersion !== args.expectedVersion || offer.version !== plan.offerVersion) {
      return rejectWithAudit("STALE_PLAN", ["VERSION_CHANGED"], order._id, order.rowVersion);
    }

    const activePo = order.activePoId ? await ctx.db.get(order.activePoId) : null;
    if (
      order.activePoId &&
      (!activePo || activePo.orderId !== order._id || activePo.storeId !== order.storeId)
    )
      return rejectWithAudit("ACTIVE_PO", ["PO_NOT_FOUND"], order._id);
    if (activePo?.status === "CANCELLED") {
      const proof = activePo.cancellationEvidenceId && (await ctx.db.get(activePo.cancellationEvidenceId));
      const oldOffer = await ctx.db.get(activePo.offerId);
      if (
        !proof ||
        !oldOffer ||
        proof.storeId !== args.storeId ||
        proof.dealerId !== oldOffer.dealerId ||
        proof.status !== "ACTIVE" ||
        proof.field !== "po_cancellation" ||
        proof.value !== activePo.number ||
        (proof.validUntil !== undefined && proof.validUntil <= now)
      )
        return rejectWithAudit("ACTIVE_PO", ["CANCELLATION_NOT_VERIFIED"], order._id);
    }
    if (activePo && !canReplaceOldPo(activePo.status)) {
      return rejectWithAudit("ACTIVE_PO", [`OLD_PO_${activePo.status}`], order._id, order.rowVersion);
    }

    // 5. Validate owner PO authorization decision (one-time & unexpired)
    if (
      decision.actor !== "OWNER" ||
      decision.action !== "APPROVE_PO" ||
      decision.outcome !== "APPROVED" ||
      decision.planId !== plan._id ||
      decision.consumedAt !== undefined ||
      !(now < decision.expiresAt)
    ) {
      return rejectWithAudit("EXPIRED", ["OWNER_DECISION_INVALID"], order._id, order.rowVersion);
    }

    const { evaluation, matchingHold, totalDeposit } = await evaluateCurrent(ctx, activeRevision, offer, now);
    if (plan.holdId !== matchingHold?._id || !sameDiff(plan.diff, evaluation.diffs)) {
      return rejectWithAudit("STALE_PLAN", ["EVIDENCE_CHANGED"], order._id);
    }
    if (!(await consentValid(ctx, plan, now))) {
      return rejectWithAudit("FORBIDDEN", ["BUYER_CONSENT_MISSING"], order._id);
    }
    if (evaluation.decision !== "ELIGIBLE" && evaluation.decision !== "NEEDS_CONSENT") {
      const isExpiry =
        evaluation.reasons.includes("HOLD_EXPIRED") || evaluation.reasons.includes("STALE_PRICE");
      return rejectWithAudit(
        isExpiry ? "EXPIRED" : "STALE_PLAN",
        evaluation.reasons,
        order._id,
        order.rowVersion,
      );
    }

    // 8. Atomic commit: create v2 revision, unique PO number, consume hold & decision, preserve v1 & DP!
    const nextRevisionVersion = activeRevision.version + 1;
    const poNumber = `PO-${order.displayNumber}-V${nextRevisionVersion}`;
    const dupPoNumber = await ctx.db
      .query("purchaseOrders")
      .withIndex("by_store_po_number", (q) => q.eq("storeId", args.storeId).eq("number", poNumber))
      .first();
    if (dupPoNumber) {
      return rejectWithAudit("ACTIVE_PO", ["PO_NUMBER_EXISTS"], order._id, order.rowVersion);
    }

    const newColor = offer.color ?? activeRevision.requirements.color;

    const newRevisionId = await ctx.db.insert("orderRevisions", {
      storeId: args.storeId,
      orderId: order._id,
      version: nextRevisionVersion,
      previousRevisionId: activeRevision._id,
      price: activeRevision.price,
      currency: "IDR",
      minimumBps: activeRevision.minimumBps,
      deadlineExclusive: activeRevision.deadlineExclusive,
      requirements: {
        ...activeRevision.requirements,
        color: newColor,
        skuHint: offer.sku,
      },
      negotiableWithConsent: activeRevision.negotiableWithConsent,
      selectedDealerId: offer.dealerId,
      selectedSku: offer.sku,
      changeReason: activePo ? `Menggantikan ${activePo.number}` : "Penerbitan PO pemulihan",
      createdAt: now,
    });

    const { balance } = budget({
      price: activeRevision.price,
      deposit: totalDeposit,
      minimumBps: activeRevision.minimumBps,
    });

    const snapshotObj = {
      storeName: store.name,
      poNumber,
      orderDisplayNumber: order.displayNumber,
      revisionVersion: nextRevisionVersion,
      previousRevisionVersion: activeRevision.version,
      replacesPoNumber: activePo?.number ?? null,
      dealerName: dealer.name,
      dealerCode: dealer.code,
      sku: offer.sku,
      productName: offer.productName,
      color: newColor,
      condition: offer.condition,
      ssdGb: offer.ssdGb,
      ramGb: offer.ramGb ?? activeRevision.requirements.minRamGb,
      officeLicense: offer.officeLicense ?? activeRevision.requirements.officeLicense,
      warrantyType: offer.warrantyType ?? activeRevision.requirements.warrantyType,
      costUnit: offer.costUnit,
      costShipping: offer.costShipping,
      costLicense: offer.costLicense,
      costOther: offer.costOther,
      totalCost: evaluation.totalCost,
      sellingPrice: activeRevision.price,
      confirmedDeposit: totalDeposit,
      remainingBalance: balance,
      holdRef: matchingHold?.ref ?? null,
      issuedAt: now,
    };

    const poId = await ctx.db.insert("purchaseOrders", {
      storeId: args.storeId,
      orderId: order._id,
      revisionId: newRevisionId,
      replacesId: activePo?._id,
      replaceReason: activePo ? `Menggantikan ${activePo.number}` : undefined,
      planId: plan._id,
      offerId: offer._id,
      holdId: matchingHold?._id,
      number: poNumber,
      status: "ISSUED",
      snapshot: JSON.stringify(snapshotObj),
      issuedAt: now,
      updatedAt: now,
    });

    if (matchingHold) {
      await ctx.db.patch(matchingHold._id, {
        status: "CONSUMED",
        consumedByPoId: poId,
      });
    }

    await ctx.db.patch(decision._id, { consumedAt: now });
    await ctx.db.patch(plan._id, { status: "CONSUMED" });
    await ctx.db.patch(recovery._id, {
      state: "ISSUED",
      nextActor: "OWNER",
      updatedAt: now,
    });
    await ctx.db.patch(order._id, {
      activeRevisionId: newRevisionId,
      activePoId: poId,
      rowVersion: order.rowVersion + 1,
      updatedAt: now,
    });

    const result = {
      ok: true as const,
      poId,
      poNumber,
      revisionId: newRevisionId,
      revisionVersion: nextRevisionVersion,
      confirmedDeposit: totalDeposit,
      remainingBalance: balance,
    };

    await ctx.db.insert("idempotencyKeys", {
      storeId: args.storeId,
      actor: "SYSTEM:PO_ISSUER",
      operation: "purchaseOrders.issue",
      key: args.idempotencyKey,
      payloadDigest: idemDigest,
      resultId: poId,
      resultJson: JSON.stringify(result),
      createdAt: now,
    });

    await appendAuditEvent(ctx, {
      storeId: args.storeId,
      caseId: recovery._id,
      orderId: order._id,
      type: "PO_ISSUED",
      actor: "SYSTEM",
      outcome: "ISSUED",
      payloadDigest: idemDigest,
      resultId: poId,
    });

    await ctx.scheduler.runAfter(0, internal.exports.renderPo.renderPo, {
      storeId: args.storeId,
      poId,
    });

    return result;
  },
});

export const getSnapshotForExport = internalQuery({
  args: {
    storeId: v.id("stores"),
    poId: v.id("purchaseOrders"),
  },
  handler: async (ctx, args) => {
    const po = await ctx.db.get(args.poId);
    if (!po || po.storeId !== args.storeId) return null;
    return {
      _id: po._id,
      number: po.number,
      status: po.status,
      snapshot: po.snapshot,
      artifactStorageId: po.artifactStorageId ?? null,
    };
  },
});

export const attachExportArtifact = internalMutation({
  args: {
    storeId: v.id("stores"),
    poId: v.id("purchaseOrders"),
    artifactStorageId: v.id("_storage"),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const po = await ctx.db.get(args.poId);
    if (!po || po.storeId !== args.storeId) return false;
    await ctx.db.patch(po._id, {
      artifactStorageId: args.artifactStorageId,
      updatedAt: getServerNowMs(),
    });
    return true;
  },
});

// Owner-only PO export query — never accessible to buyers or other stores (E11, E13).
export const getExport = query({
  args: {
    sessionToken: v.string(),
    poId: v.id("purchaseOrders"),
  },
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const po = assertStoreScope(await ctx.db.get(args.poId), session.storeId);
    const downloadUrl = po.artifactStorageId ? await ctx.storage.getUrl(po.artifactStorageId) : null;

    return {
      poId: po._id,
      number: po.number,
      status: po.status,
      snapshot: JSON.parse(po.snapshot) as Record<string, unknown>,
      artifactStorageId: po.artifactStorageId ?? null,
      downloadUrl,
      ready: downloadUrl !== null,
    };
  },
});
