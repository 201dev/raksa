import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { sha256Hex } from "./auth";
import { evaluateCurrent } from "./candidates";

type Diff = Pick<Doc<"plans">["diff"][number], "field" | "before" | "after">[];
export function diffFields(diff: Diff) {
  return diff.map(({ field, before, after }) => ({ field, before, after }));
}
export function sameDiff(a: Doc<"plans">["diff"], b: Doc<"plans">["diff"]) {
  return (
    a.every((d) => d.requiresBuyerConsent) && JSON.stringify(diffFields(a)) === JSON.stringify(diffFields(b))
  );
}
export function buyerDigest(baseRevisionId: string, diff: Diff) {
  return sha256Hex(JSON.stringify({ baseRevisionId, diff: diffFields(diff) }));
}
export async function consentValid(ctx: QueryCtx, plan: Doc<"plans">, now: number) {
  if (!plan.diff.length) return true;
  const digest = await buyerDigest(plan.baseRevisionId, plan.diff);
  const decisions = await ctx.db
    .query("decisions")
    .withIndex("by_store_case", (q) => q.eq("storeId", plan.storeId).eq("caseId", plan.caseId))
    .collect();
  const matches = decisions.filter(
    (d) =>
      d.actor === "BUYER" &&
      d.action === "BUYER_CONSENT" &&
      d.orderId === plan.orderId &&
      d.payloadDigest === digest,
  );
  return (
    !matches.some((d) => d.outcome === "REJECTED") &&
    matches.some((d) => d.outcome === "APPROVED" && d.expiresAt > now)
  );
}
export async function planReady(ctx: QueryCtx, plan: Doc<"plans">, order: Doc<"orders">, now: number) {
  if (
    plan.status !== "PROPOSED" ||
    plan.orderId !== order._id ||
    plan.storeId !== order.storeId ||
    order.activeRevisionId !== plan.baseRevisionId ||
    order.activeCaseId !== plan.caseId
  )
    return false;
  const offer = await ctx.db.get(plan.offerId);
  const revision = await ctx.db.get(plan.baseRevisionId);
  if (
    !offer ||
    !revision ||
    offer.storeId !== plan.storeId ||
    offer.version !== plan.offerVersion ||
    offer.pendingIngestion
  )
    return false;
  const { evaluation, matchingHold } = await evaluateCurrent(ctx, revision, offer, now);
  return (
    !!matchingHold &&
    matchingHold._id === plan.holdId &&
    sameDiff(plan.diff, evaluation.diffs) &&
    (evaluation.decision === "ELIGIBLE" || evaluation.decision === "NEEDS_CONSENT") &&
    (await consentValid(ctx, plan, now))
  );
}

export async function computeRequestDigest(req: {
  role: string;
  recipient: string;
  subject: string;
  body: string;
  requestVersion: number;
  offerId?: string;
  offerVersion?: number;
  diffSnapshot?: string;
}): Promise<string> {
  return sha256Hex(
    JSON.stringify({
      role: req.role,
      offerId: req.offerId,
      offerVersion: req.offerVersion,
      recipient: req.recipient,
      subject: req.subject,
      body: req.body,
      requestVersion: req.requestVersion,
      diffSnapshot: req.diffSnapshot ?? null,
    }),
  );
}

export async function computePlanDigest(plan: Doc<"plans">): Promise<string> {
  return sha256Hex(
    JSON.stringify({
      storeId: plan.storeId,
      orderId: plan.orderId,
      caseId: plan.caseId,
      baseRevisionId: plan.baseRevisionId,
      holdId: plan.holdId,
      diff: diffFields(plan.diff),
      claimIds: plan.claimIds,
      offerId: plan.offerId,
      offerVersion: plan.offerVersion,
      version: plan.version,
      snapshot: plan.snapshot,
    }),
  );
}
