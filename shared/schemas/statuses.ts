export const AVAILABILITY_STATUSES = [
  "LISTED",
  "CONFIRMED",
  "HELD",
  "EXPIRED",
  "UNAVAILABLE",
] as const;
export type AvailabilityStatus = (typeof AVAILABILITY_STATUSES)[number];

export const CANDIDATE_DECISIONS = [
  "REJECTED",
  "NEEDS_EVIDENCE",
  "NEEDS_CONSENT",
  "ELIGIBLE",
] as const;
export type CandidateDecision = (typeof CANDIDATE_DECISIONS)[number];

export const RECOVERY_STATES = [
  "INVESTIGATING",
  "WAIT_OWNER",
  "LINK_READY",
  "WAIT_REPLY",
  "READY",
  "ISSUED",
  "ESCALATED",
] as const;
export type RecoveryState = (typeof RECOVERY_STATES)[number];

export const PO_STATUSES = [
  "DRAFT",
  "DISCARDED",
  "ISSUED",
  "SENT",
  "ACKNOWLEDGED",
  "CANCEL_PENDING",
  "CANCELLED",
  "UNKNOWN",
] as const;
export type PoStatus = (typeof PO_STATUSES)[number];

export const REQUEST_ROLES = ["DEALER", "BUYER"] as const;
export type RequestRole = (typeof REQUEST_ROLES)[number];

export const REQUEST_STATUSES = [
  "DRAFT",
  "LINK_READY",
  "WAIT_REPLY",
  "RESPONDED",
  "REVOKED",
  "EXPIRED",
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const SOURCE_KINDS = ["XLSX", "PDF", "CHAT", "INVOICE", "MANUAL"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const CLAIM_STATUSES = ["ACTIVE", "SUPERSEDED", "CONFLICT", "NEEDS_REVIEW"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const DECISION_ACTIONS = [
  "APPROVE_MESSAGE",
  "APPROVE_HOLD_REQUEST",
  "APPROVE_CANCELLATION_REQUEST",
  "APPROVE_PO",
  "BUYER_CONSENT",
  "REJECT",
] as const;
export type DecisionAction = (typeof DECISION_ACTIONS)[number];

export const DECISION_OUTCOMES = ["APPROVED", "REJECTED"] as const;
export type DecisionOutcome = (typeof DECISION_OUTCOMES)[number];
