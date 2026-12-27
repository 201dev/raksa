import type { HoldProof, ReasonCode } from "../schemas/domain";

export interface TimeAndHoldInput {
  orderId: string;
  offerSku: string;
  dealerId: string;
  readyAt: number | null;
  deadlineExclusive: number;
  priceExpiresAt: number | null;
  hold: HoldProof | null;
  serverNowMs: number;
}

export function isBeforeDeadline(readyAt: number, deadlineExclusive: number): boolean {
  return readyAt < deadlineExclusive;
}

export function isNotExpired(nowMs: number, expiresAt: number): boolean {
  return nowMs < expiresAt;
}

export function evaluateTimeAndHold(input: TimeAndHoldInput): {
  hardRejects: ReasonCode[];
  evidenceGaps: ReasonCode[];
} {
  const hardRejects: ReasonCode[] = [];
  const evidenceGaps: ReasonCode[] = [];

  if (input.readyAt === null) {
    evidenceGaps.push("UNKNOWN_ETA");
  } else if (!isBeforeDeadline(input.readyAt, input.deadlineExclusive)) {
    hardRejects.push("LATE");
  }

  if (input.priceExpiresAt === null || !isNotExpired(input.serverNowMs, input.priceExpiresAt)) {
    evidenceGaps.push("STALE_PRICE");
  }

  if (input.hold === null) {
    evidenceGaps.push("NO_HOLD");
  } else {
    if (input.hold.orderId !== input.orderId) {
      evidenceGaps.push("HOLD_WRONG_ORDER");
    }
    if (input.hold.dealerId !== input.dealerId || input.hold.quantity < 1) evidenceGaps.push("NO_HOLD");
    if (input.hold.sku !== input.offerSku) {
      evidenceGaps.push("HOLD_WRONG_SKU");
    }
    if (input.hold.status !== "ACTIVE" || !isNotExpired(input.serverNowMs, input.hold.expiresAt)) {
      evidenceGaps.push("HOLD_EXPIRED");
    }
  }

  return { hardRejects, evidenceGaps };
}
