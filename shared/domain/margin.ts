import type { z } from "zod";
import { terms, rupiah } from "../schemas/order";
export function budget(input: z.input<typeof terms>) {
  const { price, deposit, minimumBps } = terms.parse(input);
  return {
    balance: price - deposit,
    maxCost: Number((BigInt(price) * BigInt(10000 - minimumBps)) / 10000n),
  };
}
export function checkMargin(input: z.input<typeof terms>, cost: number) {
  const { maxCost } = budget(input);
  const delta = maxCost - rupiah.parse(cost);
  return { delta, reason: delta >= 0 ? "MARGIN_OK" : "BELOW_MINIMUM" } as const;
}
