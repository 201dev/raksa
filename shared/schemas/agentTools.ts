import { z } from "zod";
import { ALLOWED_REZA_TOOLS, type AllowedRezaTool } from "./agentDecision";
import { PromiseDiffItemSchema } from "./domain";

export const SearchDealerHistoryArgsSchema = z.strictObject({
  dealerId: z.string().min(1),
  phrase: z.string().min(1),
  fromMs: z.int().nonnegative().optional(),
  toMs: z.int().positive().optional(),
});

export const SearchPricelistArgsSchema = z.strictObject({
  dealerId: z.string().min(1).optional(),
  query: z.string().min(1),
});

export const LookupProductSpecArgsSchema = z.strictObject({
  exactCode: z.string().min(1),
});

export const GetPreviousInvoiceArgsSchema = z.strictObject({
  dealerId: z.string().min(1),
  productRef: z.string().min(1),
});

export const CompareEvidenceArgsSchema = z.strictObject({
  claimIds: z.array(z.string().min(1)).min(1),
  field: z.string().min(1),
  skuScope: z.string().min(1),
});

export const EvaluateOfferArgsSchema = z.strictObject({
  offerId: z.string().min(1),
  offerVersion: z.int().positive(),
  baseRevision: z.int().positive(),
});

export const DraftClarificationArgsSchema = z.strictObject({
  recipientId: z.string().min(1),
  missingFields: z.array(z.string().min(1)).min(1),
  evidenceIds: z.array(z.string().min(1)),
  text: z.string().min(1).max(2000),
});

export const ProposeRecoveryArgsSchema = z.strictObject({
  candidateId: z.string().min(1),
  evidenceIds: z.array(z.string().min(1)).min(1),
  diff: z.array(PromiseDiffItemSchema),
});

export const TOOL_ARG_SCHEMAS = {
  search_dealer_history: SearchDealerHistoryArgsSchema,
  search_pricelist: SearchPricelistArgsSchema,
  lookup_product_spec: LookupProductSpecArgsSchema,
  get_previous_invoice: GetPreviousInvoiceArgsSchema,
  compare_evidence: CompareEvidenceArgsSchema,
  evaluate_offer: EvaluateOfferArgsSchema,
  draft_clarification: DraftClarificationArgsSchema,
  propose_recovery: ProposeRecoveryArgsSchema,
} as const satisfies Record<AllowedRezaTool, z.ZodTypeAny>;

export const ToolErrorCodeSchema = z.enum([
  "DISALLOWED_TOOL",
  "INVALID_ARGS",
  "NOT_FOUND",
  "VERSION_MISMATCH",
  "EXECUTION_ERROR",
]);
export type ToolErrorCode = z.infer<typeof ToolErrorCodeSchema>;

export const ToolResultEnvelopeSchema = z.strictObject({
  status: z.enum(["OK", "EMPTY", "ERROR"]),
  tool: z.string().min(1),
  readAt: z.int().nonnegative(),
  version: z.int().positive().optional(),
  evidenceRefs: z.array(z.string()),
  data: z.unknown().optional(),
  errorCode: ToolErrorCodeSchema.optional(),
  errorMessage: z.string().optional(),
});
export type ToolResultEnvelope = z.infer<typeof ToolResultEnvelopeSchema>;

export function isAllowedRezaTool(name: string): name is AllowedRezaTool {
  return (ALLOWED_REZA_TOOLS as readonly string[]).includes(name);
}
