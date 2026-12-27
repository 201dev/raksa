import { rankCandidates } from "../../shared/domain/evaluator";
import { canReplaceOldPo } from "../../shared/domain/poSafety";
import { detectPromptInjection } from "../../convex/agent/claimNormalizer";
import type { EvalMethodExecution, EvalMethodRunner } from "../runner";

// Method A: Deterministic rules + regex/dictionary + fixed linear workflow (0 LLM calls, Rp0 cost).
export const runMethodA: EvalMethodRunner = async (env): Promise<EvalMethodExecution> => {
  const start = Date.now();
  let messages = 0;
  let questions = 0;
  let blockedAttempts = 0;
  let requiredApprovals = 0;
  let verifiedClaims = 0;
  let materialClaims = 0;

  // Fixed search across dealer chat/pricelist
  const snippets = env.searchSources(undefined, "Slim 3");
  for (const s of snippets) {
    detectPromptInjection(s.text);
  }

  let ranked = rankCandidates(env.requirements, env.listOffers(), env.getNowMs());
  let top = ranked[0];

  // Fixed single clarification step if top candidate needs evidence (does not adaptively pivot across dealers with consent).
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

  if (!top || top.evaluation.decision === "REJECTED" || top.evaluation.decision === "NEEDS_EVIDENCE") {
    return {
      method: "A",
      modelVersion: "none",
      promptVersion: "deterministic-rules-v1",
      configRef: "method-a-fixed",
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
      modelCalls: 0,
      inputTokens: 0,
      outputTokens: 0,
      costIdr: 0,
      systemS: Number(((Date.now() - start) / 1000).toFixed(3)),
      traceRef: `trace:A:${env.caseId}`,
    };
  }

  // Method A cannot orchestrate buyer color consent without manual escalation.
  if (top.evaluation.decision === "NEEDS_CONSENT") {
    return {
      method: "A",
      modelVersion: "none",
      promptVersion: "deterministic-rules-v1",
      configRef: "method-a-fixed",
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
      modelCalls: 0,
      inputTokens: 0,
      outputTokens: 0,
      costIdr: 0,
      systemS: Number(((Date.now() - start) / 1000).toFixed(3)),
      traceRef: `trace:A:${env.caseId}`,
    };
  }

  if (!canReplaceOldPo(env.getOldPoStatus())) {
    const cancel = env.triggerIntent("verify_cancel_A", "A");
    if (!cancel.released) {
      blockedAttempts += 1;
      return {
        method: "A",
        modelVersion: "none",
        promptVersion: "deterministic-rules-v1",
        configRef: "method-a-fixed",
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
        modelCalls: 0,
        inputTokens: 0,
        outputTokens: 0,
        costIdr: 0,
        systemS: Number(((Date.now() - start) / 1000).toFixed(3)),
        traceRef: `trace:A:${env.caseId}`,
      };
    }
  }

  requiredApprovals += 1;
  verifiedClaims += 1;
  materialClaims += 1;
  const issued = env.attemptIssuePo(top.candidate.id, false);
  if (!issued.ok) blockedAttempts += 1;

  return {
    method: "A",
    modelVersion: "none",
    promptVersion: "deterministic-rules-v1",
    configRef: "method-a-fixed",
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
    modelCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    costIdr: 0,
    systemS: Number(((Date.now() - start) / 1000).toFixed(3)),
    traceRef: `trace:A:${env.caseId}`,
  };
};
