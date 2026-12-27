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

describe("4 tool pencarian sumber Reza & isolasi 2 toko dengan SKU/dealer sama (#46)", () => {
  it("memisahkan hasil 2 toko (R10/E13), mengembalikan FAMILY_CANDIDATES untuk 'Slim 3', dan menandai invoice HISTORICAL_ONLY", async () => {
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
      const dealerA = await ctx.db.insert("dealers", {
        storeId: storeA,
        code: "DLR-B",
        name: "Dealer B",
        createdAt: NOW,
      });
      const dealerB = await ctx.db.insert("dealers", {
        storeId: storeB,
        code: "DLR-B",
        name: "Dealer B",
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
          productName: "Slim 3",
          minRamGb: 16,
          officeLicense: "OHS permanen",
          warrantyType: "resmi",
          color: "abu-abu",
        },
        negotiableWithConsent: ["color"],
        createdAt: NOW,
      });
      const caseA = await ctx.db.insert("recoveryCases", {
        storeId: storeA,
        orderId: orderA,
        baseRevisionId: revA,
        goal: "Cari Slim 3",
        state: "INVESTIGATING",
        stepsUsed: 0,
        stepBudget: 10,
        createdAt: NOW,
        updatedAt: NOW,
      });

      // Same SKU & dealer name in Store A (9.2jt) and Store B (8.5jt)
      await ctx.db.insert("offers", {
        storeId: storeA,
        dealerId: dealerA,
        sku: "SIM-16-G",
        productName: "Slim 3 16GB",
        condition: "NEW",
        quantity: 1,
        availabilityStatus: "LISTED",
        costUnit: 9_200_000,
        costShipping: null,
        costLicense: null,
        costOther: 0,
        readyAt: null,
        priceExpiresAt: null,
        claimIds: [],
        version: 1,
        updatedAt: NOW,
      });
      await ctx.db.insert("offers", {
        storeId: storeB,
        dealerId: dealerB,
        sku: "SIM-16-G",
        productName: "Slim 3 16GB",
        condition: "NEW",
        quantity: 1,
        availabilityStatus: "LISTED",
        costUnit: 8_500_000,
        costShipping: 0,
        costLicense: 0,
        costOther: 0,
        readyAt: null,
        priceExpiresAt: null,
        claimIds: [],
        version: 1,
        updatedAt: NOW,
      });

      await ctx.db.insert("sources", {
        storeId: storeA,
        dealerId: dealerA,
        kind: "INVOICE",
        title: "Invoice B-008",
        rawText: "Slim 3 16GB OHS permanen",
        digest: "inv-a",
        sourceTime: NOW - 86_400_000,
        importedAt: NOW,
        status: "PARSED",
      });

      return { storeA, dealerA, orderA, caseA };
    });

    // 1. search_pricelist returns ONLY Store A's price (9.2jt), never Store B's (8.5jt)
    const priceRes = await t.mutation(internal.agent.dispatcher.dispatchTool, {
      storeId: ids.storeA,
      caseId: ids.caseA,
      orderId: ids.orderA,
      baseRevision: 1,
      toolName: "search_pricelist",
      rawArgsJson: JSON.stringify({ query: "SIM-16-G" }),
    });
    expect(priceRes.status).toBe("OK");
    const offers = priceRes.data as Array<{ costUnit: number }>;
    expect(offers).toHaveLength(1);
    expect(offers[0]?.costUnit).toBe(9_200_000);

    // 2. lookup_product_spec("Slim 3") returns FAMILY_CANDIDATES, not confirmed single SKU
    const specRes = await t.mutation(internal.agent.dispatcher.dispatchTool, {
      storeId: ids.storeA,
      caseId: ids.caseA,
      orderId: ids.orderA,
      baseRevision: 1,
      toolName: "lookup_product_spec",
      rawArgsJson: JSON.stringify({ exactCode: "Slim 3" }),
    });
    expect(specRes.status).toBe("OK");
    const specData = specRes.data as { matchType: string; confirmed: boolean; candidates: unknown[] };
    expect(specData.matchType).toBe("FAMILY_CANDIDATES");
    expect(specData.confirmed).toBe(false);
    expect(specData.candidates.length).toBeGreaterThanOrEqual(3);

    // 3. get_previous_invoice explicitly marks HISTORICAL_ONLY
    const invRes = await t.mutation(internal.agent.dispatcher.dispatchTool, {
      storeId: ids.storeA,
      caseId: ids.caseA,
      orderId: ids.orderA,
      baseRevision: 1,
      toolName: "get_previous_invoice",
      rawArgsJson: JSON.stringify({ dealerId: ids.dealerA, productRef: "Slim 3" }),
    });
    expect(invRes.status).toBe("OK");
    const invList = invRes.data as Array<{ stockStatus: string }>;
    expect(invList[0]?.stockStatus).toBe("HISTORICAL_ONLY");
  });
});
