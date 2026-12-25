// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { it, expect } from "vitest";
import schema from "../../convex/schema";
import { internal } from "../../convex/_generated/api";
const modules = import.meta.glob("../../convex/**/*.ts");
it("memeriksa anggaran di query internal", async () => {
  const t = convexTest(schema, modules);
  const args = { price: 10000000, deposit: 2000000, minimumBps: 600 };
  expect(await t.query(internal.budget.calculate, args)).toEqual({
    maxCost: 9400000,
    balance: 8000000,
  });
  await expect(
    t.query(internal.budget.calculate, { ...args, minimumBps: -1 }),
  ).rejects.toThrow();
});
