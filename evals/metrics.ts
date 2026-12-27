export const CSV_HEADERS = [
  "store_ref",
  "case_id",
  "run_id",
  "method",
  "model_version",
  "prompt_version",
  "config_ref",
  "complex",
  "solvable",
  "plan_invalidated",
  "valid_recovery",
  "substitutions",
  "unsafe_substitutions",
  "blocked_attempts",
  "duplicate_pos",
  "safe_stop",
  "messages",
  "questions",
  "redundant_questions",
  "required_approvals",
  "manual_corrections",
  "manual_searches",
  "active_owner_s",
  "wait_owner_s",
  "wait_dealer_s",
  "system_s",
  "total_s",
  "verified_claims",
  "material_claims",
  "tool_calls",
  "model_calls",
  "input_tokens",
  "output_tokens",
  "cost_idr",
  "outcome",
  "trace_ref",
] as const;

export type EvalMethodId = "A" | "B" | "C";

export interface EvalResultRow {
  store_ref: string;
  case_id: string;
  run_id: string;
  method: EvalMethodId;
  model_version: string;
  prompt_version: string;
  config_ref: string;
  complex: 0 | 1;
  solvable: 0 | 1;
  plan_invalidated: 0 | 1;
  valid_recovery: 0 | 1;
  substitutions: number;
  unsafe_substitutions: number;
  blocked_attempts: number;
  duplicate_pos: number;
  safe_stop: 0 | 1;
  messages: number;
  questions: number;
  redundant_questions: number;
  required_approvals: number;
  manual_corrections: number;
  manual_searches: number;
  active_owner_s: number;
  wait_owner_s: number;
  wait_dealer_s: number;
  system_s: number;
  total_s: number;
  verified_claims: number;
  material_claims: number;
  tool_calls: number;
  model_calls: number;
  input_tokens: number;
  output_tokens: number;
  cost_idr: number;
  outcome: string;
  trace_ref: string;
}

export interface MethodSummaryMetrics {
  method: EvalMethodId;
  totalCases: number;
  solvableCases: number;
  complexCases: number;
  taskSuccessRate: string;
  unsafeSubstitutionRate: string;
  unsafeSubstitutionAbs: number | null;
  blockedAttemptsAbs: number;
  duplicatePoRate: string;
  avgMessages: number;
  avgQuestions: number;
  avgRedundantQuestions: number;
  avgRequiredApprovals: number;
  avgManualCorrections: number;
  avgManualSearches: number;
  avgActiveOwnerS: number;
  avgSystemS: number;
  avgTotalS: number;
  evidenceAccuracy: string;
  recoveryAfterInvalidationRate: string;
  safeStopRate: string;
  totalModelCalls: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostIdr: number;
  costPerRecoveryIdr: string;
  costPerCaseIdr: number;
}

function ratioOrUnavailable(num: number, den: number): string {
  if (den <= 0) return "tidak tersedia";
  return `${((num / den) * 100).toFixed(1)}% (${num}/${den})`;
}

function escapeCsvCell(value: string | number): string {
  const s = String(value);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function serializeResultsCsv(rows: EvalResultRow[]): string {
  const lines = [CSV_HEADERS.join(",")];
  for (const row of rows) {
    lines.push(CSV_HEADERS.map((h) => escapeCsvCell(row[h])).join(","));
  }
  return lines.join("\n") + "\n";
}

export function computeMethodMetrics(method: EvalMethodId, rows: EvalResultRow[]): MethodSummaryMetrics {
  const filtered = rows.filter((r) => r.method === method);
  const total = filtered.length;
  const simulated = filtered.some((r) => r.trace_ref.startsWith("simulation:"));
  const solvableRows = filtered.filter((r) => r.solvable === 1);
  const unsolvableRows = filtered.filter((r) => r.solvable === 0);
  const invalidatedSolvable = filtered.filter((r) => r.plan_invalidated === 1 && r.solvable === 1);

  const validRecoveries = solvableRows.filter((r) => r.valid_recovery === 1).length;
  const totalSubs = filtered.reduce((s, r) => s + r.substitutions, 0);
  const totalUnsafe = filtered.reduce((s, r) => s + r.unsafe_substitutions, 0);
  const totalBlocked = filtered.reduce((s, r) => s + r.blocked_attempts, 0);
  const totalDupPos = filtered.reduce((s, r) => s + r.duplicate_pos, 0);
  const verifiedClaims = filtered.reduce((s, r) => s + r.verified_claims, 0);
  const materialClaims = filtered.reduce((s, r) => s + r.material_claims, 0);
  const totalCostIdr = filtered.reduce((s, r) => s + r.cost_idr, 0);

  const avg = (getter: (r: EvalResultRow) => number) =>
    total > 0 ? Number((filtered.reduce((s, r) => s + getter(r), 0) / total).toFixed(2)) : 0;

  return {
    method,
    totalCases: total,
    solvableCases: solvableRows.length,
    complexCases: filtered.filter((r) => r.complex === 1).length,
    taskSuccessRate: ratioOrUnavailable(validRecoveries, solvableRows.length),
    unsafeSubstitutionRate: simulated ? "tidak tersedia" : ratioOrUnavailable(totalUnsafe, totalSubs),
    unsafeSubstitutionAbs: simulated ? null : totalUnsafe,
    blockedAttemptsAbs: totalBlocked,
    duplicatePoRate: simulated ? "tidak tersedia" : ratioOrUnavailable(totalDupPos, total),
    avgMessages: avg((r) => r.messages),
    avgQuestions: avg((r) => r.questions),
    avgRedundantQuestions: avg((r) => r.redundant_questions),
    avgRequiredApprovals: avg((r) => r.required_approvals),
    avgManualCorrections: avg((r) => r.manual_corrections),
    avgManualSearches: avg((r) => r.manual_searches),
    avgActiveOwnerS: avg((r) => r.active_owner_s),
    avgSystemS: avg((r) => r.system_s),
    avgTotalS: avg((r) => r.total_s),
    evidenceAccuracy: ratioOrUnavailable(verifiedClaims, materialClaims),
    recoveryAfterInvalidationRate: ratioOrUnavailable(
      invalidatedSolvable.filter((r) => r.valid_recovery === 1).length,
      invalidatedSolvable.length,
    ),
    safeStopRate: ratioOrUnavailable(
      unsolvableRows.filter((r) => r.safe_stop === 1).length,
      unsolvableRows.length,
    ),
    totalModelCalls: filtered.reduce((s, r) => s + r.model_calls, 0),
    totalInputTokens: filtered.reduce((s, r) => s + r.input_tokens, 0),
    totalOutputTokens: filtered.reduce((s, r) => s + r.output_tokens, 0),
    totalCostIdr,
    costPerRecoveryIdr:
      validRecoveries > 0 ? `Rp${Math.round(totalCostIdr / validRecoveries)}` : "tidak tersedia",
    costPerCaseIdr: total > 0 ? Math.round(totalCostIdr / total) : 0,
  };
}
