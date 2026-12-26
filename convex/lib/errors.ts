import { ConvexError } from "convex/values";

export type RaksaErrorCode =
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "EXPIRED"
  | "STALE_PLAN"
  | "ACTIVE_PO"
  | "IDEMPOTENCY_CONFLICT"
  | "VALIDATION_ERROR";

export function raksaError(code: RaksaErrorCode, message: string, details?: Record<string, string | number | boolean>) {
  return new ConvexError({
    code,
    message,
    ...(details ? { details } : {}),
  });
}
