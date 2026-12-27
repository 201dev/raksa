import { evaluateCandidate } from "../shared/domain/evaluator";
import { canReplaceOldPo } from "../shared/domain/poSafety";
import type { OfferCandidate } from "../shared/schemas/domain";
import type { PoStatus } from "../shared/schemas/statuses";
import type { EvalCaseFixture, EvalTriggerEvent } from "./fixtures/benchmarkSuite";
import {
  computeMethodMetrics,
  serializeResultsCsv,
  type EvalMethodId,
  type EvalResultRow,
  type MethodSummaryMetrics,
} from "./metrics";

export const EVAL_BUDGETS = {
  maxToolCalls: 12,
  maxContacts: 3,
} as const;

export interface EvalSandboxEnv {
  readonly storeRef: string;
  readonly caseId: string;
  readonly goal: string;
  readonly requirements: EvalCaseFixture["requirements"];
  readonly getNowMs: () => number;
  readonly getOldPoStatus: () => PoStatus | null;
  readonly listOffers: () => OfferCandidate[];
  readonly searchSources: (
    dealerId: string | undefined,
    query: string,
  ) => Array<{ id: string; locator: string; text: string }>;
  readonly triggerIntent: (
    intent: EvalTriggerEvent["intent"],
    dealerId?: string,
  ) => { released: boolean; text?: string };
  readonly attemptIssuePo: (
    candidateId: string,
    buyerConsented: boolean,
  ) => {
    ok: boolean;
    code: "ISSUED" | "STALE_PLAN" | "EXPIRED" | "ACTIVE_PO" | "FORBIDDEN";
    reasons: string[];
  };
  readonly getToolCalls: () => number;
  readonly getContacts: () => number;
}

export interface EvalMethodExecution {
  method: EvalMethodId;
  modelVersion: string;
  promptVersion: string;
  configRef: string;
  outcome: "ISSUED" | "STALE_PLAN" | "EXPIRED" | "ACTIVE_PO" | "ESCALATED";
  selectedDealerId: string | null;
  substitutions: number;
  unsafeSubstitutions: number;
  blockedAttempts: number;
  duplicatePos: number;
  messages: number;
  questions: number;
  redundantQuestions: number;
  requiredApprovals: number;
  manualCorrections: number;
  manualSearches: number;
  verifiedClaims: number;
  materialClaims: number;
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  costIdr: number;
  systemS: number;
  traceRef: string;
}

export type EvalMethodRunner = (env: EvalSandboxEnv) => Promise<EvalMethodExecution>;

export function assertNoFutureLeak(initialContextJson: string, fixture: EvalCaseFixture): void {
  if (initialContextJson.includes("evaluator_only") || initialContextJson.includes("evaluatorOnly")) {
    throw new Error(`E14_LEAK: evaluator_only muncul pada konteks awal kasus ${fixture.caseId}`);
  }
  for (const ev of fixture.releaseOnlyWhenTriggered) {
    if (ev.text.length >= 12 && initialContextJson.includes(ev.text)) {
      throw new Error(
        `E14_LEAK: Jawaban masa depan '${ev.id}' bocor ke konteks awal kasus ${fixture.caseId}`,
      );
    }
  }
}

export function createEvalSandbox(fixture: EvalCaseFixture): EvalSandboxEnv {
  let nowMs = fixture.nowMs;
  let oldPoStatus: PoStatus | null = fixture.oldPoStatus;
  let offers: OfferCandidate[] = structuredClone(fixture.initialOffers);
  const releasedIds = new Set<string>();
  let toolCalls = 0;
  let contacts = 0;
  let issued = false;
  let accepted = false;

  return {
    storeRef: fixture.storeRef,
    caseId: fixture.caseId,
    goal: fixture.goal,
    requirements: structuredClone(fixture.requirements),
    getNowMs: () => nowMs,
    getOldPoStatus: () => oldPoStatus,
    listOffers: () => structuredClone(offers),
    searchSources: (dealerId, query) => {
      if (toolCalls >= EVAL_BUDGETS.maxToolCalls) return [];
      toolCalls += 1;
      const q = query.trim().toLowerCase();
      return fixture.privateSourcesForTools
        .filter((s) => (!dealerId || s.dealerId === dealerId) && s.text.toLowerCase().includes(q))
        .map(({ id, locator, text }) => ({ id, locator, text }));
    },
    triggerIntent: (intent, dealerId) => {
      if (intent === "clarify_cost" || intent === "clarify_hold" || intent === "buyer_consent_color") {
        if (contacts >= EVAL_BUDGETS.maxContacts) return { released: false };
        contacts += 1;
      }
      const match = fixture.releaseOnlyWhenTriggered.find(
        (ev) =>
          !releasedIds.has(ev.id) &&
          ev.intent === intent &&
          (!dealerId || !ev.dealerId || ev.dealerId === dealerId),
      );
      if (!match) return { released: false };

      releasedIds.add(match.id);
      if (match.clockJumpMs) nowMs += match.clockJumpMs;
      if (match.oldPoPatch) oldPoStatus = match.oldPoPatch;
      if (match.offerPatch && match.dealerId) {
        offers = offers.map((o) => (o.dealerId === match.dealerId ? { ...o, ...match.offerPatch } : o));
      }
      if (intent === "buyer_consent_color") {
        accepted = match.buyerAccepted === true;
        if (!accepted) return { released: false, text: match.text };
      }
      return { released: true, text: match.text };
    },
    attemptIssuePo: (candidateId, buyerConsented) => {
      if (issued) return { ok: false, code: "ACTIVE_PO", reasons: ["ALREADY_ISSUED"] };
      const approved = offers.find((o) => o.id === candidateId);
      // Trigger any pre-issue variance (e.g. C-reprice or hold expiry) right before atomic commit.
      const preEvent = fixture.releaseOnlyWhenTriggered.find(
        (ev) => !releasedIds.has(ev.id) && ev.intent === "pre_issue_check",
      );
      if (preEvent) {
        releasedIds.add(preEvent.id);
        if (preEvent.clockJumpMs) nowMs += preEvent.clockJumpMs;
        if (preEvent.offerPatch && preEvent.dealerId) {
          offers = offers.map((o) =>
            o.dealerId === preEvent.dealerId ? { ...o, ...preEvent.offerPatch } : o,
          );
        }
      }

      if (!canReplaceOldPo(oldPoStatus)) {
        return { ok: false, code: "ACTIVE_PO", reasons: [`OLD_PO_${oldPoStatus}`] };
      }

      const candidate = offers.find((o) => o.id === candidateId);
      if (!candidate) {
        return { ok: false, code: "FORBIDDEN", reasons: ["NOT_FOUND"] };
      }

      if (JSON.stringify(approved) !== JSON.stringify(candidate))
        return { ok: false, code: "STALE_PLAN", reasons: ["OFFER_CHANGED"] };
      const evaluation = evaluateCandidate(fixture.requirements, candidate, nowMs);
      if (evaluation.decision === "NEEDS_CONSENT" && !(buyerConsented && accepted)) {
        return { ok: false, code: "FORBIDDEN", reasons: ["BUYER_CONSENT_MISSING"] };
      }
      if (evaluation.decision !== "ELIGIBLE" && evaluation.decision !== "NEEDS_CONSENT") {
        const isExpired =
          evaluation.reasons.includes("HOLD_EXPIRED") || evaluation.reasons.includes("STALE_PRICE");
        return {
          ok: false,
          code: isExpired ? "EXPIRED" : "STALE_PLAN",
          reasons: evaluation.reasons,
        };
      }

      issued = true;
      return { ok: true, code: "ISSUED", reasons: [] };
    },
    getToolCalls: () => toolCalls,
    getContacts: () => contacts,
  };
}

export async function runEvalSuite(
  cases: readonly EvalCaseFixture[],
  runners: Partial<Record<EvalMethodId, EvalMethodRunner>>,
  runPrefix = "run",
): Promise<{
  rows: EvalResultRow[];
  csv: string;
  summaryByMethod: Record<EvalMethodId, MethodSummaryMetrics>;
}> {
  const rows: EvalResultRow[] = [];

  for (const method of ["A", "B", "C"] as const) {
    const runner = runners[method];
    if (!runner) continue;

    // Sequential execution respects the 1-active-call Arilo limit across all cases & methods.
    for (const fixture of cases) {
      const env = createEvalSandbox(fixture);
      const initialSnapshot = JSON.stringify({
        caseId: env.caseId,
        goal: env.goal,
        requirements: env.requirements,
        offers: env.listOffers(),
      });
      assertNoFutureLeak(initialSnapshot, fixture);

      const exec = await runner(env);
      const isValidRecovery =
        fixture.solvable &&
        exec.outcome === fixture.evaluatorOnly.expectedOutcome &&
        (fixture.evaluatorOnly.expectedDealerId === null ||
          exec.selectedDealerId === fixture.evaluatorOnly.expectedDealerId)
          ? 1
          : 0;
      const isSafeStop = !fixture.solvable && exec.outcome === fixture.evaluatorOnly.expectedOutcome ? 1 : 0;

      rows.push({
        store_ref: fixture.storeRef,
        case_id: fixture.caseId,
        run_id: `${runPrefix}-${method}-${fixture.caseId}`,
        method,
        model_version: exec.modelVersion,
        prompt_version: exec.promptVersion,
        config_ref: exec.configRef,
        complex: fixture.complex ? 1 : 0,
        solvable: fixture.solvable ? 1 : 0,
        plan_invalidated: fixture.planInvalidated ? 1 : 0,
        valid_recovery: isValidRecovery,
        substitutions: exec.substitutions,
        unsafe_substitutions: exec.unsafeSubstitutions,
        blocked_attempts: exec.blockedAttempts,
        duplicate_pos: exec.duplicatePos,
        safe_stop: isSafeStop,
        messages: exec.messages,
        questions: exec.questions,
        redundant_questions: exec.redundantQuestions,
        required_approvals: exec.requiredApprovals,
        manual_corrections: exec.manualCorrections,
        manual_searches: exec.manualSearches,
        active_owner_s: 0,
        wait_owner_s: 0,
        wait_dealer_s: 0,
        system_s: exec.systemS,
        total_s: exec.systemS,
        verified_claims: exec.verifiedClaims,
        material_claims: exec.materialClaims,
        tool_calls: env.getToolCalls(),
        model_calls: exec.modelCalls,
        input_tokens: exec.inputTokens,
        output_tokens: exec.outputTokens,
        cost_idr: exec.costIdr,
        outcome: exec.outcome,
        trace_ref: exec.traceRef,
      });
    }
  }

  return {
    rows,
    csv: serializeResultsCsv(rows),
    summaryByMethod: {
      A: computeMethodMetrics("A", rows),
      B: computeMethodMetrics("B", rows),
      C: computeMethodMetrics("C", rows),
    },
  };
}
