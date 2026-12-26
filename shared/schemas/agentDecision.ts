import { z } from "zod";
import { PromiseDiffItemSchema } from "./domain";

export const ALLOWED_REZA_TOOLS = [
  "search_dealer_history",
  "search_pricelist",
  "lookup_product_spec",
  "get_previous_invoice",
  "compare_evidence",
  "evaluate_offer",
  "draft_clarification",
  "propose_recovery",
] as const;

export type AllowedRezaTool = (typeof ALLOWED_REZA_TOOLS)[number];

export const AllowedRezaToolSchema = z.enum(ALLOWED_REZA_TOOLS);

const baseFields = {
  caseId: z.string().min(1),
  baseRevision: z.int().positive(),
  evidenceIds: z.array(z.string().min(1)),
  summary: z.string().min(1).max(600),
};

export const CallToolDecisionSchema = z.strictObject({
  kind: z.literal("CALL_TOOL"),
  ...baseFields,
  tool: AllowedRezaToolSchema,
  args: z.record(z.string(), z.unknown()),
  missingFields: z.array(z.string().min(1)).default([]),
});

export const AskOwnerDecisionSchema = z.strictObject({
  kind: z.literal("ASK_OWNER"),
  ...baseFields,
  question: z.string().min(1),
  options: z.array(z.string().min(1)).min(1),
});

export const WaitDecisionSchema = z.strictObject({
  kind: z.literal("WAIT"),
  ...baseFields,
  reason: z.string().min(1),
  trigger: z.string().min(1),
  waitUntilMs: z.int().positive(),
});

export const ProposeDecisionSchema = z.strictObject({
  kind: z.literal("PROPOSE"),
  ...baseFields,
  candidateId: z.string().min(1),
  evaluationRef: z.string().min(1),
  evidenceIds: z.array(z.string().min(1)).min(1),
  diffs: z.array(PromiseDiffItemSchema),
});

export const EscalateDecisionSchema = z.strictObject({
  kind: z.literal("ESCALATE"),
  ...baseFields,
  blocker: z.string().min(1),
  missingEvidence: z.array(z.string().min(1)),
  ownerOptions: z.array(z.string().min(1)).min(1),
});

export const AgentDecisionSchema = z.discriminatedUnion("kind", [
  CallToolDecisionSchema,
  AskOwnerDecisionSchema,
  WaitDecisionSchema,
  ProposeDecisionSchema,
  EscalateDecisionSchema,
]);

export type AgentDecision = z.infer<typeof AgentDecisionSchema>;
