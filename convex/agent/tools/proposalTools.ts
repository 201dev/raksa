import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import type { PromiseDiffItem } from "../../../shared/schemas/domain";
import type { ToolResultEnvelope } from "../../../shared/schemas/agentTools";
import { appendAuditEvent } from "../../lib/audit";
import { sha256Hex } from "../../lib/auth";
import { runEvaluateOffer } from "./evaluationTools";

async function validateEvidenceOwnership(
  ctx: MutationCtx,
  storeId: Id<"stores">,
  evidenceIds: string[],
): Promise<boolean> {
  for (const id of evidenceIds) {
    // Check across offers, claims, and sources (any valid evidence ID in this store)
    const asOffer = await ctx.db.get(id as Id<"offers">).catch(() => null);
    if (asOffer && "storeId" in asOffer && asOffer.storeId === storeId) continue;
    const asClaim = await ctx.db.get(id as Id<"claims">).catch(() => null);
    if (asClaim && "storeId" in asClaim && asClaim.storeId === storeId) continue;
    const asSource = await ctx.db.get(id as Id<"sources">).catch(() => null);
    if (asSource && "storeId" in asSource && asSource.storeId === storeId) continue;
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
  if (input.evidenceIds.length > 0) {
    const validRefs = await validateEvidenceOwnership(ctx, storeId, input.evidenceIds);
    if (!validRefs) {
      return {
        status: "ERROR",
        tool: "draft_clarification",
        readAt,
        evidenceRefs: [],
        errorCode: "INVALID_ARGS",
        errorMessage: "Sebagian ID bukti tidak ditemukan pada ruang toko ini.",
      };
    }

    // E04: Block wasted clarification questions for any offer already deterministically REJECTED.
    for (const evId of input.evidenceIds) {
      const offer = await ctx.db.get(evId as Id<"offers">).catch(() => null);
      if (offer && "sku" in offer && offer.storeId === storeId) {
        const evalOut = await runEvaluateOffer(ctx, storeId, orderId, readAt, {
          offerId: offer._id,
          offerVersion: offer.version,
          baseRevision,
        });
        const decision = (evalOut.data as { decision?: string } | undefined)?.decision;
        if (decision === "REJECTED") {
          return {
            status: "ERROR",
            tool: "draft_clarification",
            readAt,
            evidenceRefs: [offer._id],
            errorCode: "INVALID_ARGS",
            errorMessage: "Kandidat penawaran sudah gugur secara deterministik; tidak perlu klarifikasi tambahan.",
          };
        }
      }
    }
  }

  const existingReqs = await ctx.db
    .query("requests")
    .withIndex("by_store_case", (q) => q.eq("storeId", storeId).eq("caseId", caseId))
    .collect();

  const subject = `Klarifikasi: ${input.missingFields.join(", ")}`;
  const duplicate = existingReqs.find(
    (r) =>
      r.recipient === input.recipientId &&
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
  const payloadDigest = await sha256Hex(
    JSON.stringify({ recipientId: input.recipientId, subject, text: input.text.trim(), version: nextVersion }),
  );

  // Internal draft only — NEVER generates or activates any external link token.
  const requestId = await ctx.db.insert("requests", {
    storeId,
    caseId,
    orderId,
    role: "DEALER",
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
  if (!offer || !("sku" in offer) || offer.storeId !== storeId) {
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
  if (!validRefs) {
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
  const evalData = evalOut.data as { decision: string; reasons: string[]; evaluationRef: string };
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
  const nextVersion = existingPlans.length + 1;

  const snapshot = JSON.stringify({
    offerId: offer._id,
    offerVersion: offer.version,
    evaluationRef: evalData.evaluationRef,
    decision: evalData.decision,
    diff: input.diff,
  });
  const payloadDigest = await sha256Hex(snapshot);

  // Internal proposal only — NEVER issues any PO.
  const planId = await ctx.db.insert("plans", {
    storeId,
    caseId,
    orderId,
    baseRevisionId: order.activeRevisionId,
    version: nextVersion,
    offerId: offer._id,
    offerVersion: offer.version,
    diff: input.diff,
    claimIds: offer.claimIds,
    snapshot,
    status: "PROPOSED",
    createdAt: readAt,
  });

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
      version: nextVersion,
      status: "PROPOSED",
      decision: evalData.decision,
      evaluationRef: evalData.evaluationRef,
      payloadDigest,
    },
  };
}
