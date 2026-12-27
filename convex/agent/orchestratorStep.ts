import { rankCandidates } from "../../shared/domain/evaluator";
import type { OfferCandidate, OrderRequirements } from "../../shared/schemas/domain";

export interface PreLoopDecision {
  action: "SHORTCUT_PROPOSE" | "CALL_MODEL" | "ESCALATE";
  candidateId?: string;
  reason: string;
}

export function decideDeterministicPreStep(params: {
  requirements: OrderRequirements;
  candidates: OfferCandidate[];
  rejectedColorValues: string[];
  serverNowMs: number;
  stagnantSteps: number;
}): PreLoopDecision {
  if (params.stagnantSteps >= 2) {
    return {
      action: "ESCALATE",
      reason: "Dua langkah berturut-turut tidak menghasilkan informasi baru; perlu arahan pemilik.",
    };
  }

  const rejectedColors = new Set(params.rejectedColorValues.map((c) => c.trim().toLowerCase()));
  const eligiblePool = params.candidates.filter((c) => {
    if (c.color && rejectedColors.has(c.color.trim().toLowerCase())) {
      return false;
    }
    return true;
  });

  if (eligiblePool.length === 0) {
    return {
      action: "ESCALATE",
      reason: "Tidak ada kandidat penawaran tersisa yang belum ditolak.",
    };
  }

  const ranked = rankCandidates(params.requirements, eligiblePool, params.serverNowMs);
  const best = ranked[0];

  // E01 shortcut: if a candidate is already completely ELIGIBLE with zero promise change, skip LLM & dealer contact.
  if (best && best.evaluation.decision === "ELIGIBLE" && !best.evaluation.requiresPromiseChange) {
    return {
      action: "SHORTCUT_PROPOSE",
      candidateId: best.candidate.id,
      reason: `Kandidat ${best.candidate.sku} sudah memenuhi seluruh syarat biaya, spesifikasi, tenggat, dan hold.`,
    };
  }

  const allRejected = ranked.every((r) => r.evaluation.decision === "REJECTED");
  if (allRejected) {
    return {
      action: "ESCALATE",
      reason: "Seluruh kandidat yang tersedia gugur pada syarat biaya, spesifikasi, atau tenggat.",
    };
  }

  return {
    action: "CALL_MODEL",
    reason: "Perlu investigasi bukti atau klarifikasi lebih lanjut.",
  };
}
