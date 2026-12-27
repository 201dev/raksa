import { AgentDecisionSchema, type AgentDecision } from "../../shared/schemas/agentDecision";

export interface AriloFunctionCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface RawAriloOutput {
  text?: string;
  json?: unknown;
  functionCall?: AriloFunctionCall;
  summary?: string;
  evidenceIds?: string[];
  missingFields?: string[];
}

export interface ParseDecisionOptions {
  caseId: string;
  baseRevision: number;
  knownEvidenceIds: ReadonlySet<string>;
  rawOutput: RawAriloOutput;
  retryRepair?: (validationError: string) => Promise<RawAriloOutput>;
}

export interface ParseDecisionResult {
  decision: AgentDecision;
  repaired: boolean;
  fellBackToEscalate: boolean;
  validationError?: string;
}

function validateCandidate(
  raw: RawAriloOutput,
  caseId: string,
  baseRevision: number,
  knownEvidenceIds: ReadonlySet<string>,
): { ok: true; decision: AgentDecision } | { ok: false; error: string } {
  let candidate: unknown;

  if (raw.functionCall) {
    candidate = {
      kind: "CALL_TOOL",
      caseId,
      baseRevision,
      tool: raw.functionCall.name,
      args: raw.functionCall.arguments,
      evidenceIds: raw.evidenceIds ?? [],
      missingFields: raw.missingFields ?? [],
      summary: raw.summary ?? `Memanggil alat ${raw.functionCall.name}.`,
    };
  } else if (raw.json !== undefined) {
    candidate = raw.json;
  } else if (raw.text !== undefined) {
    try {
      candidate = JSON.parse(raw.text);
    } catch {
      return { ok: false, error: "Keluaran model bukan JSON yang valid." };
    }
  } else {
    return { ok: false, error: "Keluaran model kosong." };
  }

  const parsed = AgentDecisionSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    };
  }

  if (parsed.data.caseId !== caseId || parsed.data.baseRevision !== baseRevision)
    return { ok: false, error: "Kasus atau versi keputusan tidak cocok." };
  const fabricatedIds = parsed.data.evidenceIds.filter((id) => !knownEvidenceIds.has(id));
  if (fabricatedIds.length > 0) {
    return {
      ok: false,
      error: `ID bukti tidak ditemukan di konteks server: ${fabricatedIds.join(", ")}`,
    };
  }

  return { ok: true, decision: parsed.data };
}

function buildSafeEscalation(caseId: string, baseRevision: number, validationError: string): AgentDecision {
  return {
    kind: "ESCALATE",
    caseId,
    baseRevision,
    evidenceIds: [],
    blocker: "Reza belum dapat memastikan langkah berikutnya secara otomatis dan perlu peninjauan pemilik.",
    missingEvidence: [validationError],
    ownerOptions: [
      "Tinjau bukti terbaru secara manual",
      "Ulangi pengecekan setelah memperbarui catatan dealer",
    ],
    summary: "Memerlukan peninjauan pemilik sebelum melanjutkan pemulihan.",
  };
}

export async function parseAriloDecision(options: ParseDecisionOptions): Promise<ParseDecisionResult> {
  const first = validateCandidate(
    options.rawOutput,
    options.caseId,
    options.baseRevision,
    options.knownEvidenceIds,
  );
  if (first.ok) {
    return { decision: first.decision, repaired: false, fellBackToEscalate: false };
  }

  if (options.retryRepair) {
    const repairedRaw = await options.retryRepair(first.error);
    const second = validateCandidate(
      repairedRaw,
      options.caseId,
      options.baseRevision,
      options.knownEvidenceIds,
    );
    if (second.ok) {
      return { decision: second.decision, repaired: true, fellBackToEscalate: false };
    }
    return {
      decision: buildSafeEscalation(options.caseId, options.baseRevision, second.error),
      repaired: false,
      fellBackToEscalate: true,
      validationError: second.error,
    };
  }

  return {
    decision: buildSafeEscalation(options.caseId, options.baseRevision, first.error),
    repaired: false,
    fellBackToEscalate: true,
    validationError: first.error,
  };
}
