import {
  OfferCandidateSchema,
  OrderRequirementsSchema,
  type EvaluationResult,
  type OfferCandidate,
  type OrderRequirements,
  type PromiseDiffItem,
  type ReasonCode,
} from "../schemas/domain";
import { evaluateCost } from "./cost";
import { evaluateTimeAndHold } from "./timing";

export type OwnerPriority = "ETA_FIRST" | "COST_FIRST";

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

export function checkProduct(
  req: Pick<OrderRequirements, "minSsdGb" | "productName" | "condition">,
  offer: Pick<OfferCandidate, "ssdGb" | "productName" | "condition">,
): "SPEC_MISMATCH" | "CONFLICT" | null {
  if (req.condition && normalize(offer.condition ?? "") === "unknown") return "CONFLICT";
  if (req.condition && offer.condition && normalize(req.condition) !== normalize(offer.condition))
    return "SPEC_MISMATCH";
  if (req.minSsdGb && offer.ssdGb != null && offer.ssdGb < req.minSsdGb) return "SPEC_MISMATCH";
  if ((req.condition && !offer.condition) || (req.minSsdGb && offer.ssdGb == null)) return "CONFLICT";
  if (
    req.productName &&
    !(normalize(offer.productName ?? "") + " ").startsWith(normalize(req.productName) + " ")
  )
    return "CONFLICT";
  return null;
}

export function evaluateCandidate(
  rawRequirements: OrderRequirements,
  rawCandidate: OfferCandidate,
  serverNowMs: number,
): EvaluationResult {
  const req = OrderRequirementsSchema.parse(rawRequirements);
  const candidate = OfferCandidateSchema.parse(rawCandidate);

  const hardRejects: ReasonCode[] = [];
  const evidenceGaps: ReasonCode[] = [];
  const consentReasons: ReasonCode[] = [];
  const diffs: PromiseDiffItem[] = [];

  if (
    candidate.availabilityStatus === "UNAVAILABLE" ||
    candidate.availabilityStatus === "EXPIRED" ||
    candidate.quantity < 1
  ) {
    hardRejects.push("OUT_OF_STOCK");
  }

  const costEval = evaluateCost(req.terms, candidate.cost);
  for (const r of costEval.reasons) {
    if (r === "MARGIN_LOW") hardRejects.push(r);
    else evidenceGaps.push(r);
  }

  const timeEval = evaluateTimeAndHold({
    orderId: req.orderId,
    offerSku: candidate.sku,
    dealerId: candidate.dealerId,
    readyAt: candidate.readyAt,
    deadlineExclusive: req.deadlineExclusive,
    priceExpiresAt: candidate.priceExpiresAt,
    hold: candidate.hold,
    serverNowMs,
  });
  hardRejects.push(...timeEval.hardRejects);
  evidenceGaps.push(...timeEval.evidenceGaps);

  const mismatch = checkProduct(req, candidate);
  if (mismatch === "SPEC_MISMATCH") hardRejects.push(mismatch);
  if (mismatch === "CONFLICT") evidenceGaps.push(mismatch);
  if (serverNowMs >= req.deadlineExclusive) hardRejects.push("LATE");

  // Hard specs: RAM, Office license, warranty cannot be negotiated in P0.
  if (candidate.ramGb !== null && candidate.ramGb < req.minRamGb) {
    hardRejects.push("SPEC_MISMATCH");
  }
  if (
    candidate.officeLicense !== null &&
    normalize(candidate.officeLicense) !== normalize(req.officeLicense)
  ) {
    hardRejects.push("SPEC_MISMATCH");
  }
  if (candidate.warrantyType !== null && normalize(candidate.warrantyType) !== normalize(req.warrantyType)) {
    hardRejects.push("SPEC_MISMATCH");
  }

  if (candidate.hasConflict) evidenceGaps.push("CONFLICT");
  if (candidate.hasAmbiguousSku) evidenceGaps.push("AMBIGUOUS_SKU");
  if (
    candidate.ramGb === null ||
    candidate.officeLicense === null ||
    candidate.warrantyType === null ||
    candidate.color === null
  ) {
    evidenceGaps.push("CONFLICT");
  }

  // Color diff: only negotiable if "color" is explicitly allowed in negotiableWithConsent.
  if (candidate.color !== null && normalize(candidate.color) !== normalize(req.color)) {
    const canNegotiateColor = req.negotiableWithConsent.some((f) => normalize(f) === "color");
    if (canNegotiateColor) {
      diffs.push({
        field: "color",
        before: req.color,
        after: candidate.color,
        requiresBuyerConsent: true,
      });
      consentReasons.push("COLOR_CHANGE_CONSENT");
    } else {
      hardRejects.push("SPEC_MISMATCH");
    }
  }

  const dedupe = (list: ReasonCode[]) => Array.from(new Set(list));
  const decision =
    hardRejects.length > 0
      ? "REJECTED"
      : evidenceGaps.length > 0
        ? "NEEDS_EVIDENCE"
        : consentReasons.length > 0
          ? "NEEDS_CONSENT"
          : "ELIGIBLE";

  const reasons = dedupe([...hardRejects, ...evidenceGaps, ...consentReasons]);

  return {
    candidateId: candidate.id,
    decision,
    reasons,
    knownCost: costEval.knownCost,
    totalCost: costEval.totalCost,
    maxCost: costEval.maxCost,
    marginDelta: costEval.marginDelta,
    marginBps: costEval.marginBps,
    unknownCostFields: costEval.unknownCostFields,
    diffs,
    requiresPromiseChange: diffs.length > 0,
  };
}

const DECISION_ORDER = {
  ELIGIBLE: 0,
  NEEDS_CONSENT: 1,
  NEEDS_EVIDENCE: 2,
  REJECTED: 3,
} as const;

export function rankCandidates(
  requirements: OrderRequirements,
  candidates: OfferCandidate[],
  serverNowMs: number,
  priority: OwnerPriority = "ETA_FIRST",
): Array<{ candidate: OfferCandidate; evaluation: EvaluationResult }> {
  const evaluated = candidates.map((candidate) => ({
    candidate,
    evaluation: evaluateCandidate(requirements, candidate, serverNowMs),
  }));

  return evaluated.sort((a, b) => {
    const dOrder = DECISION_ORDER[a.evaluation.decision] - DECISION_ORDER[b.evaluation.decision];
    if (dOrder !== 0) return dOrder;

    const pOrder = Number(a.evaluation.requiresPromiseChange) - Number(b.evaluation.requiresPromiseChange);
    if (pOrder !== 0) return pOrder;

    const etaA = a.candidate.readyAt ?? Number.MAX_SAFE_INTEGER;
    const etaB = b.candidate.readyAt ?? Number.MAX_SAFE_INTEGER;
    const costA = a.evaluation.totalCost ?? Number.MAX_SAFE_INTEGER;
    const costB = b.evaluation.totalCost ?? Number.MAX_SAFE_INTEGER;

    if (priority === "ETA_FIRST") {
      if (etaA !== etaB) return etaA - etaB;
      if (costA !== costB) return costA - costB;
    } else {
      if (costA !== costB) return costA - costB;
      if (etaA !== etaB) return etaA - etaB;
    }

    return a.candidate.id.localeCompare(b.candidate.id);
  });
}
