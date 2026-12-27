import { z } from "zod";
import { rupiah, terms } from "./order";
import { AVAILABILITY_STATUSES, CANDIDATE_DECISIONS, PO_STATUSES } from "./statuses";

export const nullableRupiah = rupiah.nullable();

export const CostBreakdownSchema = z.strictObject({
  unit: nullableRupiah,
  shipping: nullableRupiah,
  license: nullableRupiah,
  other: nullableRupiah,
});
export type CostBreakdown = z.infer<typeof CostBreakdownSchema>;

export const OrderRequirementsSchema = z.strictObject({
  orderId: z.string().min(1),
  terms,
  deadlineExclusive: z.int().positive(),
  minRamGb: z.int().positive(),
  minSsdGb: z.int().positive().optional(),
  productName: z.string().trim().min(1).optional(),
  condition: z.string().trim().min(1).optional(),
  officeLicense: z.string().min(1),
  warrantyType: z.string().min(1),
  color: z.string().min(1),
  negotiableWithConsent: z.array(z.string()),
});
export type OrderRequirements = z.infer<typeof OrderRequirementsSchema>;

export const HoldProofSchema = z.strictObject({
  holdId: z.string().min(1),
  dealerId: z.string().min(1),
  orderId: z.string().min(1),
  sku: z.string().min(1),
  ref: z.string().min(1),
  quantity: z.int().positive(),
  expiresAt: z.int().positive(),
  status: z.enum(["ACTIVE", "CONSUMED", "EXPIRED", "RELEASED"]),
});
export type HoldProof = z.infer<typeof HoldProofSchema>;

export const OfferCandidateSchema = z.strictObject({
  id: z.string().min(1),
  dealerId: z.string().min(1),
  sku: z.string().min(1),
  availabilityStatus: z.enum(AVAILABILITY_STATUSES),
  quantity: z.int().nonnegative(),
  cost: CostBreakdownSchema,
  ramGb: z.int().nonnegative().nullable(),
  ssdGb: z.int().positive().nullish(),
  productName: z.string().optional(),
  condition: z.string().optional(),
  officeLicense: z.string().min(1).nullable(),
  warrantyType: z.string().min(1).nullable(),
  color: z.string().min(1).nullable(),
  readyAt: z.int().positive().nullable(),
  priceExpiresAt: z.int().positive().nullable(),
  hasConflict: z.boolean().default(false),
  hasAmbiguousSku: z.boolean().default(false),
  hold: HoldProofSchema.nullable().default(null),
});
export type OfferCandidate = z.infer<typeof OfferCandidateSchema>;

export const ReasonCodeSchema = z.enum([
  "MARGIN_LOW",
  "LATE",
  "SPEC_MISMATCH",
  "OUT_OF_STOCK",
  "UNKNOWN_COST",
  "UNKNOWN_ETA",
  "AMBIGUOUS_SKU",
  "CONFLICT",
  "STALE_PRICE",
  "NO_HOLD",
  "HOLD_EXPIRED",
  "HOLD_WRONG_ORDER",
  "HOLD_WRONG_SKU",
  "COLOR_CHANGE_CONSENT",
]);
export type ReasonCode = z.infer<typeof ReasonCodeSchema>;

export const PromiseDiffItemSchema = z.strictObject({
  field: z.string().min(1),
  before: z.string(),
  after: z.string(),
  requiresBuyerConsent: z.boolean(),
});
export type PromiseDiffItem = z.infer<typeof PromiseDiffItemSchema>;

export const EvaluationResultSchema = z.strictObject({
  candidateId: z.string().min(1),
  decision: z.enum(CANDIDATE_DECISIONS),
  reasons: z.array(ReasonCodeSchema),
  knownCost: rupiah,
  totalCost: rupiah.nullable(),
  maxCost: rupiah,
  marginDelta: z.int().nullable(),
  marginBps: z.int().nullable(),
  unknownCostFields: z.array(z.enum(["unit", "shipping", "license", "other"])),
  diffs: z.array(PromiseDiffItemSchema),
  requiresPromiseChange: z.boolean(),
});
export type EvaluationResult = z.infer<typeof EvaluationResultSchema>;

export const PoStatusSchema = z.enum(PO_STATUSES);
