import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { evaluateCurrent } from "../../lib/candidates";
import type { ToolResultEnvelope } from "../../../shared/schemas/agentTools";

export async function runCompareEvidence(
  ctx: MutationCtx,
  storeId: Id<"stores">,
  readAt: number,
  input: { claimIds: string[]; field: string; skuScope: string },
): Promise<ToolResultEnvelope> {
  const loaded = (
    await Promise.all(
      input.claimIds.map((id) => {
        const ref = ctx.db.normalizeId("claims", id);
        return ref && ctx.db.get(ref);
      }),
    )
  ).filter((c): c is NonNullable<typeof c> => Boolean(c && c.storeId === storeId));

  if (loaded.length === 0) {
    return { status: "EMPTY", tool: "compare_evidence", readAt, evidenceRefs: [], data: null };
  }

  const targetScope = input.skuScope.trim().toLowerCase();
  const inScope = loaded.filter(
    (c) =>
      c.field === input.field &&
      c.status !== "SUPERSEDED" &&
      c.status !== "NEEDS_REVIEW" &&
      (c.skuScope.trim().toLowerCase() === targetScope || c.skuScope.trim().toLowerCase() === "general"),
  );
  const outOfScope = loaded.filter((c) => !inScope.includes(c));
  const expired = inScope.filter((c) => c.validUntil !== undefined && readAt >= c.validUntil);
  const validClaims = inScope.filter((c) => c.validUntil === undefined || readAt < c.validUntil);

  const distinctValues = Array.from(new Set(validClaims.map((c) => c.value.trim().toLowerCase())));
  const hasConflict = distinctValues.length > 1 || validClaims.some((c) => c.status === "CONFLICT");

  return {
    status: "OK",
    tool: "compare_evidence",
    readAt,
    evidenceRefs: loaded.map((c) => c._id),
    data: {
      field: input.field,
      skuScope: input.skuScope,
      hasConflict,
      distinctValues,
      supportingClaims: validClaims.map((c) => ({
        claimId: c._id,
        skuScope: c.skuScope,
        value: c.value,
        locator: c.locator,
        validUntil: c.validUntil ?? null,
        status: c.status,
      })),
      expiredClaimIds: expired.map((c) => c._id),
      outOfScopeClaimIds: outOfScope.map((c) => c._id),
      needsVerification: hasConflict || validClaims.length === 0 || expired.length > 0,
    },
  };
}

export async function runEvaluateOffer(
  ctx: MutationCtx,
  storeId: Id<"stores">,
  orderId: Id<"orders">,
  readAt: number,
  input: { offerId: string; offerVersion: number; baseRevision: number },
): Promise<ToolResultEnvelope> {
  const id = ctx.db.normalizeId("offers", input.offerId);
  const offer = id && (await ctx.db.get(id));
  if (!offer || offer.storeId !== storeId) {
    return {
      status: "ERROR",
      tool: "evaluate_offer",
      readAt,
      evidenceRefs: [],
      errorCode: "NOT_FOUND",
      errorMessage: "Penawaran tidak ditemukan di toko ini.",
    };
  }
  if (offer.version !== input.offerVersion) {
    return {
      status: "ERROR",
      tool: "evaluate_offer",
      readAt,
      version: offer.version,
      evidenceRefs: [offer._id],
      errorCode: "VERSION_MISMATCH",
      errorMessage: "Versi penawaran sudah berubah. Muat ulang data terbaru.",
    };
  }
  if (offer.pendingIngestion) {
    return {
      status: "ERROR",
      tool: "evaluate_offer",
      readAt,
      version: offer.version,
      evidenceRefs: [offer._id],
      errorCode: "VERSION_MISMATCH",
      errorMessage: "Bukti baru untuk penawaran ini masih diproses.",
    };
  }

  const order = await ctx.db.get(orderId);
  const revision = order?.activeRevisionId ? await ctx.db.get(order.activeRevisionId) : null;
  if (!order || order.storeId !== storeId || !revision) {
    return {
      status: "ERROR",
      tool: "evaluate_offer",
      readAt,
      evidenceRefs: [],
      errorCode: "NOT_FOUND",
      errorMessage: "Order atau revisi aktif tidak ditemukan.",
    };
  }
  if (revision.version !== input.baseRevision) {
    return {
      status: "ERROR",
      tool: "evaluate_offer",
      readAt,
      version: revision.version,
      evidenceRefs: [offer._id],
      errorCode: "VERSION_MISMATCH",
      errorMessage: "Revisi pesanan aktif sudah berubah.",
    };
  }

  const { evaluation, matchingHold } = await evaluateCurrent(ctx, revision, offer, readAt);
  const evaluationRef = `eval:${offer._id}:v${offer.version}:r${revision.version}:${evaluation.decision}`;

  return {
    status: "OK",
    tool: "evaluate_offer",
    readAt,
    version: offer.version,
    evidenceRefs: [offer._id, ...offer.claimIds],
    data: {
      ...evaluation,
      holdId: matchingHold?._id,
      evaluationRef,
    },
  };
}
