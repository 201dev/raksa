// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it } from "vitest";
import schema from "../../convex/schema";
import { internal } from "../../convex/_generated/api";
import { clearTestClock, setTestClock } from "../../convex/lib/clock";

const modules = import.meta.glob("../../convex/**/*.ts");

afterEach(() => {
  clearTestClock();
});

describe("recoveries state, checkpoint & budget (#35)", () => {
  it("memuat konteks kasus terbaru secara terisolasi toko dan memperbarui checkpoint/state", async () => {
    const t = convexTest(schema, modules);
    const NOW = 1_767_000_000_000;
    const DEADLINE = NOW + 48 * 3_600_000;
    setTestClock(NOW);

    const ids = await t.run(async (ctx) => {
      const storeA = await ctx.db.insert("stores", {
        name: "Toko A",
        slug: "toko-a",
        timezone: "Asia/Jakarta",
        createdAt: NOW,
      });
      const storeB = await ctx.db.insert("stores", {
        name: "Toko B",
        slug: "toko-b",
        timezone: "Asia/Jakarta",
        createdAt: NOW,
      });
      const orderA = await ctx.db.insert("orders", {
        storeId: storeA,
        displayNumber: "RQ-0281",
        customerLabel: "Budi",
        rowVersion: 1,
        deadlineExclusive: DEADLINE,
        createdAt: NOW,
        updatedAt: NOW,
      });
      const revA = await ctx.db.insert("orderRevisions", {
        storeId: storeA,
        orderId: orderA,
        version: 1,
        price: 10_000_000,
        currency: "IDR",
        minimumBps: 600,
        deadlineExclusive: DEADLINE,
        requirements: {
          productName: "Laptop 14",
          minRamGb: 16,
          officeLicense: "OHS permanen",
          warrantyType: "resmi",
          color: "abu-abu",
        },
        negotiableWithConsent: ["color"],
        createdAt: NOW,
      });
      await ctx.db.patch(orderA, { activeRevisionId: revA });

      const caseA = await ctx.db.insert("recoveryCases", {
        storeId: storeA,
        orderId: orderA,
        baseRevisionId: revA,
        goal: "Cari pengganti Dealer A",
        state: "INVESTIGATING",
        stepsUsed: 0,
        stepBudget: 10,
        createdAt: NOW,
        updatedAt: NOW,
      });

      return { storeA, storeB, orderA, caseA };
    });

    const ctxA = await t.query(internal.recoveries.loadCaseContext, {
      storeId: ids.storeA,
      caseId: ids.caseA,
      orderId: ids.orderA,
    });
    expect(ctxA?.order.displayNumber).toBe("RQ-0281");
    expect(ctxA?.recovery.stepBudget).toBe(10);

    // Cross-store read must return null
    const ctxCross = await t.query(internal.recoveries.loadCaseContext, {
      storeId: ids.storeB,
      caseId: ids.caseA,
      orderId: ids.orderA,
    });
    expect(ctxCross).toBeNull();

    await t.mutation(internal.recoveries.updateCaseState, {
      storeId: ids.storeA,
      caseId: ids.caseA,
      state: "WAIT_OWNER",
      stepsUsed: 2,
      checkpoint: "await:draft_clarification",
      reason: "Menunggu persetujuan draf",
      nextActor: "OWNER",
    });

    const updated = await t.query(internal.recoveries.loadCaseContext, {
      storeId: ids.storeA,
      caseId: ids.caseA,
      orderId: ids.orderA,
    });
    expect(updated?.recovery.state).toBe("WAIT_OWNER");
    expect(updated?.recovery.stepsUsed).toBe(2);
    expect(updated?.recovery.checkpoint).toBe("await:draft_clarification");
  });
});
