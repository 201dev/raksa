import { budget } from "./margin";
import {
  CostBreakdownSchema,
  type CostBreakdown,
  type ReasonCode,
} from "../schemas/domain";
import type { terms } from "../schemas/order";
import type { z } from "zod";

export type CostField = keyof CostBreakdown;

export interface CostEvaluation {
  knownCost: number;
  totalCost: number | null;
  maxCost: number;
  marginDelta: number | null;
  marginBps: number | null;
  unknownCostFields: CostField[];
  reasons: ReasonCode[];
}

export function isMarginEligible(price: number, hpp: number, minimumBps: number): boolean {
  return BigInt(price - hpp) * 10000n >= BigInt(price) * BigInt(minimumBps);
}

export function evaluateCost(
  orderTerms: z.input<typeof terms>,
  rawCost: CostBreakdown,
): CostEvaluation {
  const { maxCost } = budget(orderTerms);
  const cost = CostBreakdownSchema.parse(rawCost);
  const entries: [CostField, number | null][] = [
    ["unit", cost.unit],
    ["shipping", cost.shipping],
    ["license", cost.license],
    ["other", cost.other],
  ];

  let knownCost = 0;
  const unknownCostFields: CostField[] = [];
  for (const [field, value] of entries) {
    if (value === null) {
      unknownCostFields.push(field);
    } else {
      knownCost += value;
    }
  }

  const reasons: ReasonCode[] = [];
  // All cost components are non-negative, so if knownCost already violates minimum_bps, reject immediately.
  if (!isMarginEligible(orderTerms.price, knownCost, orderTerms.minimumBps)) {
    reasons.push("MARGIN_LOW");
    return {
      knownCost,
      totalCost: unknownCostFields.length === 0 ? knownCost : null,
      maxCost,
      marginDelta: maxCost - knownCost,
      marginBps: Number((BigInt(orderTerms.price - knownCost) * 10000n) / BigInt(orderTerms.price)),
      unknownCostFields,
      reasons,
    };
  }

  if (unknownCostFields.length > 0) {
    reasons.push("UNKNOWN_COST");
    return {
      knownCost,
      totalCost: null,
      maxCost,
      marginDelta: null,
      marginBps: null,
      unknownCostFields,
      reasons,
    };
  }

  return {
    knownCost,
    totalCost: knownCost,
    maxCost,
    marginDelta: maxCost - knownCost,
    marginBps: Number((BigInt(orderTerms.price - knownCost) * 10000n) / BigInt(orderTerms.price)),
    unknownCostFields: [],
    reasons: [],
  };
}
