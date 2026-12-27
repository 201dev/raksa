import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { OfferCandidate, OrderRequirements } from "../../shared/schemas/domain";
import { evaluateCandidate } from "../../shared/domain/evaluator";

export function requirements(revision: Doc<"orderRevisions">, totalDeposit: number) {
  const req: OrderRequirements = {
    orderId: revision.orderId,
    terms: {
      price: revision.price,
      deposit: totalDeposit,
      minimumBps: revision.minimumBps,
    },
    deadlineExclusive: revision.deadlineExclusive,
    minSsdGb: revision.requirements.minSsdGb,
    condition: revision.requirements.condition ?? "NEW",
    productName: revision.requirements.productName,
    minRamGb: revision.requirements.minRamGb,
    officeLicense: revision.requirements.officeLicense,
    warrantyType: revision.requirements.warrantyType,
    color: revision.requirements.color,
    negotiableWithConsent: revision.negotiableWithConsent,
  };

  return req;
}

export async function candidateFor(ctx: QueryCtx, offer: Doc<"offers">, holds: Doc<"holds">[], now: number) {
  const matchingHold = holds
    .filter(
      (h) =>
        h.status === "ACTIVE" &&
        h.dealerId === offer.dealerId &&
        h.sku === offer.sku &&
        (!h.offerId || h.offerId === offer._id),
    )
    .sort((a, b) => b.expiresAt - a.expiresAt)[0];
  const claimIds = matchingHold?.sourceClaimId
    ? [...offer.claimIds, matchingHold.sourceClaimId]
    : offer.claimIds;
  const claims = await Promise.all(claimIds.map((id) => ctx.db.get(id)));
  const hasConflict =
    !offer.claimIds.length ||
    Boolean(matchingHold && !matchingHold.sourceClaimId) ||
    Boolean(offer.pendingIngestion) ||
    claims.some(
      (c) =>
        !c ||
        c.storeId !== offer.storeId ||
        c.dealerId !== offer.dealerId ||
        c.skuScope !== offer.sku ||
        c.status !== "ACTIVE" ||
        (c.validUntil != null && c.validUntil <= now),
    );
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
    productName: offer.productName,
    condition: offer.condition,
    ssdGb: offer.ssdGb ?? null,
    ramGb: offer.ramGb ?? null,
    officeLicense: offer.officeLicense ?? null,
    warrantyType: offer.warrantyType ?? null,
    color: offer.color ?? null,
    readyAt: offer.readyAt,
    priceExpiresAt: offer.priceExpiresAt,
    hasConflict,
    hasAmbiguousSku: !offer.sku.trim() || /^ROW-/.test(offer.sku),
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

  return { candidate, matchingHold, claims };
}

export async function evaluateCurrent(
  ctx: QueryCtx,
  revision: Doc<"orderRevisions">,
  offer: Doc<"offers">,
  now: number,
) {
  const { storeId, orderId } = revision;
  const payments = await ctx.db
    .query("payments")
    .withIndex("by_store_order", (q) => q.eq("storeId", storeId).eq("orderId", orderId))
    .collect();
  const totalDeposit = payments.reduce((sum, p) => sum + p.amount, 0);
  const holds = await ctx.db
    .query("holds")
    .withIndex("by_store_order", (q) => q.eq("storeId", storeId).eq("orderId", orderId))
    .collect();
  const { candidate, matchingHold } = await candidateFor(ctx, offer, holds, now);
  const evaluation = evaluateCandidate(requirements(revision, totalDeposit), candidate, now);
  return { evaluation, matchingHold, totalDeposit };
}
