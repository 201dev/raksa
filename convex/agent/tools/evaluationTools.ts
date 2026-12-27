import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { evaluateCandidate } from "../../../shared/domain/evaluator";
import type { OfferCandidate, OrderRequirements } from "../../../shared/schemas/domain";
import type { ToolResultEnvelope } from "../../../shared/schemas/agentTools";

export async function runCompareEvidence(
  ctx: MutationCtx,
  storeId: Id<"stores">,
  readAt: number,
  input: { claimIds: string[]; field: string; skuScope: string },
): Promise<ToolResultEnvelope> {
  const loaded = (
    await Promise.all(input.claimIds.map((id) => ctx.db.get(id as Id<"claims">)))
  ).filter((c): c is NonNullable<typeof c> => Boolean(c && c.storeId === storeId));

  if (loaded.length === 0) {
    return { status: "EMPTY", tool: "compare_evidence", readAt, evidenceRefs: [], data: null };
  }

  const targetScope = input.skuScope.trim().toLowerCase();
  const inScope = loaded.filter(
    (c) =>
      c.status !== "SUPERSEDED" &&
      (c.skuScope.trim().toLowerCase() === targetScope ||
        c.skuScope.trim().toLowerCase() === "general"),
  );
  const outOfScope = loaded.filter((c) => !inScope.includes(c));
  const expired = inScope.filter((c) => c.validUntil !== undefined && readAt >= c.validUntil);
  const validClaims = inScope.filter((c) => c.validUntil === undefined || readAt < c.validUntil);

  const distinctValues = Array.from(
    new Set(validClaims.map((c) => c.value.trim().toLowerCase())),
  );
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
  const offer = await ctx.db.get(input.offerId as Id<"offers">);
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

  const claims = (
    await Promise.all(offer.claimIds.map((id) => ctx.db.get(id)))
  ).filter((c): c is NonNullable<typeof c> => Boolean(c && c.storeId === storeId));
  const hasConflict = claims.some((c) => c.status === "CONFLICT");

  const payments = await ctx.db
    .query("payments")
    .withIndex("by_store_order", (q) => q.eq("storeId", storeId).eq("orderId", order._id))
    .collect();
  const totalDeposit = payments.reduce((sum, p) => sum + p.amount, 0);

  const holds = await ctx.db
    .query("holds")
    .withIndex("by_store_order", (q) => q.eq("storeId", storeId).eq("orderId", order._id))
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
    hasConflict,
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
  const evaluationRef = `eval:${offer._id}:v${offer.version}:r${revision.version}:${evaluation.decision}`;

  return {
    status: "OK",
    tool: "evaluate_offer",
    readAt,
    version: offer.version,
    evidenceRefs: [offer._id, ...offer.claimIds],
    data: {
      ...evaluation,
      evaluationRef,
    },
  };
}
