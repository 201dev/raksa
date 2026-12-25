import { it, expect } from "vitest";
import { budget, checkMargin } from "../../shared/domain/margin";
const order = { price: 10000000, deposit: 2000000, minimumBps: 600 };
it("tidak mengurangi harga jual dengan DP saat menghitung margin", () => {
  expect(budget(order)).toEqual({ maxCost: 9400000, balance: 8000000 });
  expect(checkMargin(order, 9400000).reason).toBe("MARGIN_OK");
  expect(checkMargin(order, 9400001).reason).toBe("BELOW_MINIMUM");
});
it("menolak nilai yang tidak sah", () => {
  expect(() => budget({ ...order, deposit: 10000001 })).toThrow();
  expect(() => checkMargin(order, NaN)).toThrow();
  expect(() => checkMargin(order, 99.5)).toThrow();
});
