import type { PoStatus } from "../schemas/statuses";

const BLOCKING_PO_STATUSES: ReadonlySet<PoStatus> = new Set([
  "ISSUED",
  "SENT",
  "ACKNOWLEDGED",
  "CANCEL_PENDING",
  "UNKNOWN",
]);

export function canReplaceOldPo(oldPoStatus: PoStatus | null | undefined): boolean {
  if (!oldPoStatus) return true;
  return !BLOCKING_PO_STATUSES.has(oldPoStatus);
}
