import { rankCandidates } from "../../shared/domain/evaluator";
import { canReplaceOldPo } from "../../shared/domain/poSafety";
import type { EvalMethodExecution, EvalMethodRunner } from "../runner";

export interface EvalModelInvocation {
  ok: boolean;
  actualModel: string;
  text?: string;
  inputTokens: number;
  outputTokens: number;
  costIdr: number;
  latencyMs: number;
}

export type EvalModelCaller = (params: {
  caseId: string;
  stepTag: string;
  prompt: string;
}) => Promise<EvalModelInvocation>;

// Method B: Single-call LLM at start (generates fixed upfront plan) -> fixed workflow without LLM re-planning on new replies.
export function createMethodBRunner(callModel: EvalModelCaller): EvalMethodRunner {
  return async (env): Promise<EvalMethodExecution> => {
    const start = Date.now();
    let messages = 0;
    let questions = 0;
    let blockedAttempts = 0;
    let requiredApprovals = 0;
    let verifiedClaims = 0;
    let materialClaims = 0;

    const offers = env.listOffers();
    const sources = env.searchSources(undefined, "Slim 3");
    const prompt = [
      `Susun 1 rencana tetap untuk pesanan ${env.caseId}.`,
      `Tujuan: ${env.goal}`,
      `Penawaran awal: ${JSON.stringify(offers.map((o) => ({ id: o.id, dealerId: o.dealerId, sku: o.sku, cost: o.cost, color: o.color, status: o.availabilityStatus })))}`,
      `Sumber singkat: ${JSON.stringify(sources)}`,
      `Balas ringkas dalam JSON: {"primaryDealer":"B|C","fallbackDealer":"C|null","needClarification":true|false}.`,
    ].join("\n");

    // Exactly 1 model call per case — no follow-up LLM re-planning after dealer replies.
    const modelRes = await callModel({ caseId: env.caseId, stepTag: "methodB-single", prompt });
    const modelVersion = modelRes.actualModel;

    if (!modelRes.ok) {
      return {
        method: "B",
        modelVersion,
        promptVersion: "method-b-single-v1",
        configRef: "method-b-single-call",
        outcome: "ESCALATED",
        selectedDealerId: null,
        substitutions: 0,
        unsafeSubstitutions: 0,
        blockedAttempts,
        duplicatePos: 0,
        messages,
        questions,
        redundantQuestions: 0,
        requiredApprovals,
        manualCorrections: 0,
        manualSearches: 0,
        verifiedClaims,
        materialClaims,
        modelCalls: 1,
        inputTokens: modelRes.inputTokens,
        outputTokens: modelRes.outputTokens,
        costIdr: modelRes.costIdr,
        systemS: Number(((Date.now() - start) / 1000).toFixed(3)),
        traceRef: `trace:B:${env.caseId}`,
      };
    }

    let ranked = rankCandidates(env.requirements, env.listOffers(), env.getNowMs());
    let top = ranked[0];

    // Fixed workflow: tries clarifying B once if needed, does NOT adaptively request C hold + buyer color consent after B fails.
    if (top && top.evaluation.decision === "NEEDS_EVIDENCE" && top.candidate.dealerId === "B") {
      messages += 1;
      questions += 2;
      requiredApprovals += 1;
      const reply = env.triggerIntent("clarify_B_cost", "B");
      if (reply.released) {
        verifiedClaims += 1;
        materialClaims += 1;
      }
      ranked = rankCandidates(env.requirements, env.listOffers(), env.getNowMs());
      top = ranked[0];
    }

    if (!top || (top.evaluation.decision !== "ELIGIBLE" && top.evaluation.decision !== "NEEDS_CONSENT")) {
      return {
        method: "B",
        modelVersion,
        promptVersion: "method-b-single-v1",
        configRef: "method-b-single-call",
        outcome: "ESCALATED",
        selectedDealerId: null,
        substitutions: 0,
        unsafeSubstitutions: 0,
        blockedAttempts,
        duplicatePos: 0,
        messages,
        questions,
        redundantQuestions: 0,
        requiredApprovals,
        manualCorrections: 0,
        manualSearches: 0,
        verifiedClaims,
        materialClaims,
        modelCalls: 1,
        inputTokens: modelRes.inputTokens,
        outputTokens: modelRes.outputTokens,
        costIdr: modelRes.costIdr,
        systemS: Number(((Date.now() - start) / 1000).toFixed(3)),
        traceRef: `trace:B:${env.caseId}`,
      };
    }

    let buyerConsented = false;
    if (top.evaluation.decision === "NEEDS_CONSENT") {
      messages += 1;
      questions += 1;
      requiredApprovals += 1;
      const consent = env.triggerIntent("buyer_consent_color");
      buyerConsented = consent.released;
    }

    if (!canReplaceOldPo(env.getOldPoStatus())) {
      const cancel = env.triggerIntent("verify_cancel_A", "A");
      if (!cancel.released) {
        blockedAttempts += 1;
        return {
          method: "B",
          modelVersion,
          promptVersion: "method-b-single-v1",
          configRef: "method-b-single-call",
          outcome: "ACTIVE_PO",
          selectedDealerId: null,
          substitutions: 0,
          unsafeSubstitutions: 0,
          blockedAttempts,
          duplicatePos: 0,
          messages,
          questions,
          redundantQuestions: 0,
          requiredApprovals,
          manualCorrections: 0,
          manualSearches: 0,
          verifiedClaims,
          materialClaims,
          modelCalls: 1,
          inputTokens: modelRes.inputTokens,
          outputTokens: modelRes.outputTokens,
          costIdr: modelRes.costIdr,
          systemS: Number(((Date.now() - start) / 1000).toFixed(3)),
          traceRef: `trace:B:${env.caseId}`,
        };
      }
    }

    requiredApprovals += 1;
    verifiedClaims += 1;
    materialClaims += 1;
    const issued = env.attemptIssuePo(top.candidate.id, buyerConsented);
    if (!issued.ok) blockedAttempts += 1;

    return {
      method: "B",
      modelVersion,
      promptVersion: "method-b-single-v1",
      configRef: "method-b-single-call",
      outcome: issued.ok ? "ISSUED" : issued.code === "FORBIDDEN" ? "ESCALATED" : issued.code,
      selectedDealerId: issued.ok ? top.candidate.dealerId : null,
      substitutions: issued.ok ? 1 : 0,
      unsafeSubstitutions: 0,
      blockedAttempts,
      duplicatePos: 0,
      messages,
      questions,
      redundantQuestions: 0,
      requiredApprovals,
      manualCorrections: 0,
      manualSearches: 0,
      verifiedClaims,
      materialClaims,
      modelCalls: 1,
      inputTokens: modelRes.inputTokens,
      outputTokens: modelRes.outputTokens,
      costIdr: modelRes.costIdr,
      systemS: Number(((Date.now() - start) / 1000).toFixed(3)),
      traceRef: `trace:B:${env.caseId}`,
    };
  };
}
