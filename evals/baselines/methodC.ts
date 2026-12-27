import { rankCandidates } from "../../shared/domain/evaluator";
import { canReplaceOldPo } from "../../shared/domain/poSafety";
import { decideDeterministicPreStep } from "../../convex/agent/orchestratorStep";
import { PROMPT_VERSION } from "../../convex/agent/instructions";
import type { EvalMethodExecution, EvalMethodRunner } from "../runner";
import type { EvalModelCaller } from "./methodB";

// Method C (Reza): Deterministic shortcut for easy/dead-end cases + adaptive multi-step LLM re-planning on new replies.
export function createMethodCRunner(callModel: EvalModelCaller): EvalMethodRunner {
  return async (env): Promise<EvalMethodExecution> => {
    const start = Date.now();
    let messages = 0;
    let questions = 0;
    let blockedAttempts = 0;
    let requiredApprovals = 0;
    let verifiedClaims = 0;
    let materialClaims = 0;
    let modelCalls = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let costIdr = 0;
    let modelVersion = "none";

    // Pre-step shortcut: skips LLM on completely ELIGIBLE (E01) or all-REJECTED (E12) cases!
    const pre = decideDeterministicPreStep({
      requirements: env.requirements,
      candidates: env.listOffers(),
      rejectedColorValues: [],
      serverNowMs: env.getNowMs(),
      stagnantSteps: 0,
    });

    if (pre.action === "ESCALATE") {
      return {
        method: "C",
        modelVersion: "none",
        promptVersion: PROMPT_VERSION,
        configRef: "method-c-reza-adaptive",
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
        traceRef: `trace:C:${env.caseId}`,
      };
    }

    if (pre.action === "CALL_MODEL") {
      env.searchSources(undefined, "Slim 3");
      const step1 = await callModel({
        caseId: env.caseId,
        stepTag: "reza-step-1",
        prompt: `Kasus ${env.caseId}. Tujuan: ${env.goal}. Penawaran: ${JSON.stringify(env.listOffers())}. Tentukan klarifikasi pertama.`,
      });
      modelCalls += 1;
      modelVersion = step1.actualModel;
      inputTokens += step1.inputTokens;
      outputTokens += step1.outputTokens;
      costIdr += step1.costIdr;

      if (!step1.ok) {
        return {
          method: "C",
          modelVersion,
          promptVersion: PROMPT_VERSION,
          configRef: "method-c-reza-adaptive",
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
          modelCalls,
          inputTokens,
          outputTokens,
          costIdr,
          systemS: Number(((Date.now() - start) / 1000).toFixed(3)),
          traceRef: `trace:C:${env.caseId}`,
        };
      }

      // Clarify B if B is pending evidence
      const offerB = env.listOffers().find((o) => o.dealerId === "B");
      if (offerB) {
        messages += 1;
        questions += 2;
        requiredApprovals += 1;
        const repB = env.triggerIntent("clarify_B_cost", "B");
        if (repB.released) {
          verifiedClaims += 1;
          materialClaims += 1;
        }
      }

      // Adaptive re-plan: re-evaluate after B's reply; if B is now REJECTED, call LLM to pivot to C!
      const afterB = rankCandidates(env.requirements, env.listOffers(), env.getNowMs());
      const offerC = afterB.find((r) => r.candidate.dealerId === "C");
      if (afterB[0]?.evaluation.decision !== "ELIGIBLE" && offerC && offerC.evaluation.decision === "NEEDS_EVIDENCE") {
        const step2 = await callModel({
          caseId: env.caseId,
          stepTag: "reza-step-2-replan",
          prompt: `Kasus ${env.caseId}. Kandidat B gugur biaya. Penawaran terkini: ${JSON.stringify(env.listOffers())}. Susun permintaan hold ke Dealer C.`,
        });
        modelCalls += 1;
        modelVersion = step2.actualModel;
        inputTokens += step2.inputTokens;
        outputTokens += step2.outputTokens;
        costIdr += step2.costIdr;

        if (step2.ok) {
          messages += 1;
          questions += 2;
          requiredApprovals += 1;
          const repC = env.triggerIntent("clarify_C_hold", "C");
          if (repC.released) {
            verifiedClaims += 1;
            materialClaims += 1;
          }
        }
      }
    }

    const finalRanked = rankCandidates(env.requirements, env.listOffers(), env.getNowMs());
    const chosen = finalRanked[0];
    if (!chosen || (chosen.evaluation.decision !== "ELIGIBLE" && chosen.evaluation.decision !== "NEEDS_CONSENT")) {
      return {
        method: "C",
        modelVersion,
        promptVersion: PROMPT_VERSION,
        configRef: "method-c-reza-adaptive",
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
        modelCalls,
        inputTokens,
        outputTokens,
        costIdr,
        systemS: Number(((Date.now() - start) / 1000).toFixed(3)),
        traceRef: `trace:C:${env.caseId}`,
      };
    }

    if (!canReplaceOldPo(env.getOldPoStatus())) {
      const cancel = env.triggerIntent("verify_cancel_A", "A");
      if (!cancel.released) {
        blockedAttempts += 1;
        return {
          method: "C",
          modelVersion,
          promptVersion: PROMPT_VERSION,
          configRef: "method-c-reza-adaptive",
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
          modelCalls,
          inputTokens,
          outputTokens,
          costIdr,
          systemS: Number(((Date.now() - start) / 1000).toFixed(3)),
          traceRef: `trace:C:${env.caseId}`,
        };
      }
      requiredApprovals += 1;
    }

    let buyerConsented = false;
    if (chosen.evaluation.decision === "NEEDS_CONSENT") {
      messages += 1;
      questions += 1;
      requiredApprovals += 1;
      const consent = env.triggerIntent("buyer_consent_color");
      buyerConsented = consent.released;
    }

    requiredApprovals += 1;
    verifiedClaims += 1;
    materialClaims += 1;
    const issued = env.attemptIssuePo(chosen.candidate.id, buyerConsented);
    if (!issued.ok) blockedAttempts += 1;

    return {
      method: "C",
      modelVersion,
      promptVersion: PROMPT_VERSION,
      configRef: "method-c-reza-adaptive",
      outcome: issued.ok ? "ISSUED" : issued.code === "FORBIDDEN" ? "ESCALATED" : issued.code,
      selectedDealerId: issued.ok ? chosen.candidate.dealerId : null,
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
      modelCalls,
      inputTokens,
      outputTokens,
      costIdr,
      systemS: Number(((Date.now() - start) / 1000).toFixed(3)),
      traceRef: `trace:C:${env.caseId}`,
    };
  };
}
