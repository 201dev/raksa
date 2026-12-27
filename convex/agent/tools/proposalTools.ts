import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import type { PromiseDiffItem } from "../../../shared/schemas/domain";
import type { ToolResultEnvelope } from "../../../shared/schemas/agentTools";
import { appendAuditEvent } from "../../lib/audit";
import {
  buyerDigest,
  computePlanDigest,
  computeRequestDigest,
  consentValid,
  diffFields,
} from "../../lib/decisions";
import { runEvaluateOffer } from "./evaluationTools";

async function validateEvidenceOwnership(
  ctx: MutationCtx,
  storeId: Id<"stores">,
  evidenceIds: string[],
): Promise<boolean> {
  for (const id of evidenceIds) {
    const ref =
      ctx.db.normalizeId("offers", id) ??
      ctx.db.normalizeId("claims", id) ??
      ctx.db.normalizeId("sources", id);
    if (ref && (await ctx.db.get(ref))?.storeId === storeId) continue;
    return false;
  }
  return true;
}

export async function runDraftClarification(
  ctx: MutationCtx,
  storeId: Id<"stores">,
  caseId: Id<"recoveryCases">,
  orderId: Id<"orders">,
  baseRevision: number,
  readAt: number,
  input: {
    recipientId: string;
    missingFields: string[];
    evidenceIds: string[];
    text: string;
  },
): Promise<ToolResultEnvelope> {
  const dealerId = ctx.db.normalizeId("dealers", input.recipientId);
  if (!dealerId || (await ctx.db.get(dealerId))?.storeId !== storeId)
    return {
      status: "ERROR",
      tool: "draft_clarification",
      readAt,
      evidenceRefs: [],
      errorCode: "INVALID_ARGS",
      errorMessage: "Dealer tidak dikenal.",
    };
  const invalid = (errorMessage: string): ToolResultEnvelope => ({
    status: "ERROR",
    tool: "draft_clarification",
    readAt,
    evidenceRefs: [],
    errorCode: "INVALID_ARGS",
    errorMessage,
  });
  if (!input.evidenceIds.length || !(await validateEvidenceOwnership(ctx, storeId, input.evidenceIds))) {
    return invalid("Bukti klarifikasi tidak valid di toko ini.");
  }
  let target: { offerId?: Id<"offers">; offerVersion?: number } = {};
  for (const id of new Set(input.evidenceIds)) {
    const offerId = ctx.db.normalizeId("offers", id);
    if (!offerId) continue;
    const offer = await ctx.db.get(offerId);
    if (target.offerId || !offer || offer.dealerId !== dealerId)
      return invalid("Pilih satu penawaran milik dealer tujuan.");
    const evalOut = await runEvaluateOffer(ctx, storeId, orderId, readAt, {
      offerId,
      offerVersion: offer.version,
      baseRevision,
    });
    if (evalOut.status !== "OK" || (evalOut.data as { decision?: string })?.decision === "REJECTED") {
      return invalid("Kandidat sudah gugur atau tidak dapat diperiksa.");
    }
    target = { offerId, offerVersion: offer.version };
  }

  const existingReqs = await ctx.db
    .query("requests")
    .withIndex("by_store_case", (q) => q.eq("storeId", storeId).eq("caseId", caseId))
    .collect();

  const subject = `Klarifikasi: ${input.missingFields.join(", ")}`;
  const duplicate = existingReqs.find(
    (r) =>
      r.recipient === input.recipientId &&
      r.offerId === target.offerId &&
      r.offerVersion === target.offerVersion &&
      r.subject === subject &&
      r.body.trim() === input.text.trim() &&
      r.status !== "REVOKED" &&
      r.status !== "EXPIRED",
  );
  if (duplicate) {
    return {
      status: "ERROR",
      tool: "draft_clarification",
      readAt,
      evidenceRefs: input.evidenceIds,
      errorCode: "INVALID_ARGS",
      errorMessage: "Draf klarifikasi yang sama sudah ada untuk penerima ini.",
    };
  }

  const nextVersion = existingReqs.length + 1;
  const payloadDigest = await computeRequestDigest({
    ...target,
    role: "DEALER",
    recipient: input.recipientId,
    subject,
    body: input.text.trim(),
    requestVersion: nextVersion,
  });

  // Internal draft only — NEVER generates or activates any external link token.
  const requestId = await ctx.db.insert("requests", {
    storeId,
    caseId,
    orderId,
    role: "DEALER",
    ...target,
    subject,
    recipient: input.recipientId,
    requestVersion: nextVersion,
    body: input.text.trim(),
    status: "DRAFT",
    expiresAt: readAt + 24 * 3_600_000,
    createdAt: readAt,
  });

  await appendAuditEvent(ctx, {
    storeId,
    caseId,
    orderId,
    type: "CLARIFICATION_DRAFTED",
    actor: "REZA",
    evidenceIds: input.evidenceIds,
    outcome: "DRAFT",
    payloadDigest,
    resultId: requestId,
  });

  return {
    status: "OK",
    tool: "draft_clarification",
    readAt,
    version: nextVersion,
    evidenceRefs: input.evidenceIds,
    data: { requestId, status: "DRAFT", requestVersion: nextVersion, payloadDigest },
  };
}

export async function runProposeRecovery(
  ctx: MutationCtx,
  storeId: Id<"stores">,
  caseId: Id<"recoveryCases">,
  orderId: Id<"orders">,
  baseRevision: number,
  readAt: number,
  input: {
    candidateId: string;
    evidenceIds: string[];
    diff: PromiseDiffItem[];
  },
): Promise<ToolResultEnvelope> {
  const offer = await ctx.db.get(input.candidateId as Id<"offers">).catch(() => null);
  if (
    !offer ||
    !ctx.db.normalizeId("offers", input.candidateId) ||
    !("sku" in offer) ||
    offer.storeId !== storeId
  ) {
    return {
      status: "ERROR",
      tool: "propose_recovery",
      readAt,
      evidenceRefs: [],
      errorCode: "NOT_FOUND",
      errorMessage: "Kandidat penawaran tidak ditemukan di toko ini.",
    };
  }

  const validRefs = await validateEvidenceOwnership(ctx, storeId, input.evidenceIds);
  if (
    !validRefs ||
    !input.evidenceIds.some((id) => id === offer._id || offer.claimIds.some((c) => c === id))
  ) {
    return {
      status: "ERROR",
      tool: "propose_recovery",
      readAt,
      evidenceRefs: [],
      errorCode: "INVALID_ARGS",
      errorMessage: "Sebagian ID bukti tidak valid atau bukan milik toko ini.",
    };
  }

  // Re-evaluate deterministically on server: only ELIGIBLE or NEEDS_CONSENT can be proposed.
  const evalOut = await runEvaluateOffer(ctx, storeId, orderId, readAt, {
    offerId: offer._id,
    offerVersion: offer.version,
    baseRevision,
  });
  if (evalOut.status !== "OK") {
    return evalOut;
  }
  const evalData = evalOut.data as {
    diffs: PromiseDiffItem[];
    holdId: Id<"holds">;
    decision: string;
    reasons: string[];
    evaluationRef: string;
  };
  if (evalData.decision !== "ELIGIBLE" && evalData.decision !== "NEEDS_CONSENT") {
    return {
      status: "ERROR",
      tool: "propose_recovery",
      readAt,
      version: offer.version,
      evidenceRefs: [offer._id],
      errorCode: "INVALID_ARGS",
      errorMessage: `Kandidat belum layak diajukan (status: ${evalData.decision}).`,
    };
  }

  const order = await ctx.db.get(orderId);
  if (!order || order.storeId !== storeId || !order.activeRevisionId) {
    return {
      status: "ERROR",
      tool: "propose_recovery",
      readAt,
      evidenceRefs: [],
      errorCode: "NOT_FOUND",
      errorMessage: "Pesanan aktif tidak ditemukan.",
    };
  }

  const existingPlans = await ctx.db
    .query("plans")
    .withIndex("by_store_case", (q) => q.eq("storeId", storeId).eq("caseId", caseId))
    .collect();
  const diffDigest = await buyerDigest(order.activeRevisionId, evalData.diffs);
  const declined = (
    await ctx.db
      .query("decisions")
      .withIndex("by_store_case", (q) => q.eq("storeId", storeId).eq("caseId", caseId))
      .collect()
  ).some((d) => d.actor === "BUYER" && d.outcome === "REJECTED" && d.payloadDigest === diffDigest);
  if (
    declined ||
    existingPlans.some(
      (p) =>
        p.offerId === offer._id &&
        p.offerVersion === offer.version &&
        p.holdId === evalData.holdId &&
        p.baseRevisionId === order.activeRevisionId,
    )
  ) {
    return {
      tool: "propose_recovery",
      status: "ERROR",
      readAt,
      evidenceRefs: [],
      errorCode: "INVALID_ARGS",
      errorMessage: "Perubahan sudah ditolak atau rencana ini sudah dibuat.",
    };
  }
  for (const plan of existingPlans)
    if (plan.status === "PROPOSED") await ctx.db.patch(plan._id, { status: "STALE" });
  const nextVersion = existingPlans.length + 1;

  const snapshot = JSON.stringify({
    offerId: offer._id,
    offerVersion: offer.version,
    cost: [offer.costUnit, offer.costShipping, offer.costLicense, offer.costOther],
    sku: offer.sku,
    dealerId: offer.dealerId,
    holdId: evalData.holdId,
    evaluationRef: evalData.evaluationRef,
    decision: evalData.decision,
    diff: evalData.diffs,
  });

  // Internal proposal only — NEVER issues any PO.
  const planId = await ctx.db.insert("plans", {
    storeId,
    caseId,
    orderId,
    baseRevisionId: order.activeRevisionId,
    version: nextVersion,
    offerId: offer._id,
    offerVersion: offer.version,
    diff: evalData.diffs,
    holdId: evalData.holdId,
    claimIds: offer.claimIds,
    snapshot,
    status: "PROPOSED",
    createdAt: readAt,
  });

  const plan = (await ctx.db.get(planId))!;
  const payloadDigest = await computePlanDigest(plan);
  let requestId: Id<"requests"> | undefined;
  if (!(await consentValid(ctx, plan, readAt))) {
    requestId = await ctx.db.insert("requests", {
      storeId,
      caseId,
      orderId,
      role: "BUYER",
      planId,
      recipient: order.customerLabel,
      requestVersion: nextVersion,
      subject: "Persetujuan perubahan warna",
      body: "Apakah Anda menyetujui perubahan warna ini?",
      diffSnapshot: JSON.stringify(diffFields(plan.diff)),
      status: "DRAFT",
      createdAt: readAt,
      expiresAt: readAt + 86_400_000,
    });
  }
  await appendAuditEvent(ctx, {
    storeId,
    caseId,
    orderId,
    type: "RECOVERY_PROPOSED",
    actor: "REZA",
    evidenceIds: input.evidenceIds,
    outcome: evalData.decision,
    payloadDigest,
    resultId: planId,
  });

  return {
    status: "OK",
    tool: "propose_recovery",
    readAt,
    version: nextVersion,
    evidenceRefs: input.evidenceIds,
    data: {
      planId,
      requestId,
      version: nextVersion,
      status: "PROPOSED",
      decision: evalData.decision,
      evaluationRef: evalData.evaluationRef,
      payloadDigest,
    },
  };
}
