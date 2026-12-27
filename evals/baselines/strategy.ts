import { z } from "zod";
import { rankCandidates } from "../../shared/domain/evaluator";
import { canReplaceOldPo } from "../../shared/domain/poSafety";
import { detectPromptInjection } from "../../convex/agent/claimNormalizer";
import { EVAL_BUDGETS, type EvalSandboxEnv, type EvalMethodExecution } from "../runner";
import type { EvalModelCaller } from "./methodB";

const planSchema = z.strictObject({
  steps: z
    .array(
      z.strictObject({
        index: z.int().nonnegative(),
        action: z.enum(["cost", "hold", "select"]),
      }),
    )
    .max(12),
});
type Plan = z.infer<typeof planSchema>["steps"];

// A ranks once, B plans once, C can choose again after each observation.
export async function runStrategy(env: EvalSandboxEnv, method: "A" | "B" | "C", call?: EvalModelCaller) {
  const start = Date.now();
  const result: EvalMethodExecution = {
    method,
    modelVersion: "none",
    promptVersion: "simulation-v2-" + method,
    configRef: "synthetic-" + method,
    outcome: "ESCALATED",
    selectedDealerId: null,
    substitutions: 0,
    unsafeSubstitutions: 0,
    blockedAttempts: 0,
    duplicatePos: 0,
    messages: 0,
    questions: 0,
    redundantQuestions: 0,
    requiredApprovals: 0,
    manualCorrections: 0,
    manualSearches: 0,
    verifiedClaims: 0,
    materialClaims: 0,
    modelCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    costIdr: 0,
    systemS: 0,
    traceRef: "simulation:" + method + ":" + env.caseId,
  };
  function finish() {
    result.systemS = (Date.now() - start) / 1000;
    return result;
  }
  const rank = () => rankCandidates(env.requirements, env.listOffers(), env.getNowMs());
  const initial = env.listOffers();
  const sources = Array.from(new Set(initial.map((o) => o.dealerId))).flatMap((dealerId) =>
    env
      .searchSources(dealerId, "")
      .filter((s) => !detectPromptInjection(s.text).detected)
      .map((s) => ({ dealerId, text: s.text })),
  );
  const observations: string[] = [];
  const asked = new Set<string>();
  let steps: Plan = [];
  if (method === "A") {
    for (const { candidate, evaluation } of rank()) {
      if (evaluation.decision === "REJECTED") continue;
      const index = initial.findIndex((o) => o.id === candidate.id);
      if (evaluation.decision === "NEEDS_EVIDENCE") {
        const cost =
          evaluation.unknownCostFields.length > 0 || candidate.hasConflict || !candidate.officeLicense;
        steps.push({ index, action: cost ? "cost" : "hold" });
      }
      steps.push({ index, action: "select" });
    }
  }
  for (let i = 0; i < EVAL_BUDGETS.maxToolCalls; i++) {
    const ranked = rank();
    const best = ranked[0];
    if (!best) return finish();
    if (method === "C" && best.evaluation.decision === "ELIGIBLE") {
      steps = [{ index: initial.findIndex((o) => o.id === best.candidate.id), action: "select" }];
    } else if (method === "C" && best.evaluation.decision === "REJECTED") return finish();
    else if (call && (method === "C" || i === 0)) {
      const offers = env
        .listOffers()
        .map(({ id, ...o }, index) => ({
          ...o,
          index,
          reasons: ranked.find((r) => r.candidate.id === id)?.evaluation.reasons,
        }));
      const prompt = JSON.stringify({
        goal: env.goal,
        requirements: env.requirements,
        offers,
        sources,
        observations,
        task:
          method === "B"
            ? "Susun seluruh urutan termasuk alternatif jika pilihan gugur."
            : "Pilih satu langkah berikut berdasarkan bukti terkini.",
      });
      const response = await call({ caseId: env.caseId, stepTag: method + "-" + i, prompt });
      result.modelVersion = response.actualModel;
      result.modelCalls += response.attemptCount ?? 1;
      result.inputTokens += response.inputTokens;
      result.outputTokens += response.outputTokens;
      result.costIdr += response.costIdr;
      if (!response.ok || !response.text) return finish();
      try {
        steps = planSchema.parse(JSON.parse(response.text)).steps;
      } catch {
        return finish();
      }
      if (steps.some((s) => s.index >= initial.length) || (method === "C" && steps.length !== 1))
        return finish();
    }
    const step = steps.shift();
    if (!step) return finish();
    const pick = ranked.find((r) => r.candidate.id === initial[step.index]?.id);
    if (!pick || pick.evaluation.decision === "REJECTED") continue;
    const { candidate, evaluation } = pick;
    if (step.action !== "select") {
      const key = candidate.id + ":" + step.action;
      if (asked.has(key) || evaluation.decision !== "NEEDS_EVIDENCE") {
        result.redundantQuestions++;
        continue;
      }
      if (env.getContacts() >= EVAL_BUDGETS.maxContacts) return finish();
      asked.add(key);
      result.messages++;
      result.questions++;
      result.requiredApprovals++;
      const reply = env.triggerIntent(
        step.action === "cost" ? "clarify_cost" : "clarify_hold",
        candidate.dealerId,
      );
      observations.push(reply.text ?? "Belum ada bukti tambahan.");
      continue;
    }
    if (evaluation.decision === "NEEDS_EVIDENCE") continue;
    if (!canReplaceOldPo(env.getOldPoStatus())) {
      if (!env.triggerIntent("verify_cancel").released) {
        result.blockedAttempts++;
        result.outcome = "ACTIVE_PO";
        return finish();
      }
      result.requiredApprovals++;
    }
    let consent = false;
    if (evaluation.decision === "NEEDS_CONSENT") {
      if (env.getContacts() >= EVAL_BUDGETS.maxContacts) return finish();
      result.messages++;
      result.questions++;
      result.requiredApprovals++;
      consent = env.triggerIntent("buyer_consent_color").released;
      if (!consent) return finish();
    }
    result.requiredApprovals++;
    const issued = env.attemptIssuePo(candidate.id, consent);
    if (issued.ok) {
      result.outcome = "ISSUED";
      result.selectedDealerId = candidate.dealerId;
      result.substitutions++;
    } else {
      result.blockedAttempts++;
      result.outcome = issued.code === "FORBIDDEN" ? "ESCALATED" : issued.code;
    }
    return finish();
  }
  return finish();
}
