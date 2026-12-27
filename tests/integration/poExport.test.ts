// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it } from "vitest";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import { buildPoPdfBytes } from "../../convex/exports/poPdfBuilder";
import { sha256Hex } from "../../convex/lib/auth";
import { clearTestClock, setTestClock } from "../../convex/lib/clock";

const modules = import.meta.glob("../../convex/**/*.ts");

afterEach(() => {
  clearTestClock();
});

describe("exports.renderPo (pdf-lib) & purchaseOrders.getExport (#62)", () => {
  it("merender buffer PDF valid (%PDF) dari snapshot imutabel dan menegakkan isolasi toko pada getExport (E11, E13)", async () => {
    const NOW = 1_767_000_000_000;
    const pdfBytes = await buildPoPdfBytes({
      storeName: "Surya Komputer",
      poNumber: "PO-RQ-0281-V2",
      orderDisplayNumber: "RQ-0281",
      revisionVersion: 2,
      replacesPoNumber: "PO-A-1",
      dealerName: "Dealer C",
      dealerCode: "DLR-C",
      sku: "SIM-16-B",
      productName: "Slim 3 16GB Biru",
      color: "biru",
      ramGb: 16,
      officeLicense: "OHS permanen",
      warrantyType: "resmi",
      costUnit: 9_200_000,
      costShipping: 100_000,
      costLicense: 0,
      costOther: 0,
      totalCost: 9_300_000,
      holdRef: "HLD-C-0281",
      issuedAt: NOW,
    });

    const header = new TextDecoder().decode(pdfBytes.slice(0, 5));
    expect(header).toBe("%PDF-");
    expect(pdfBytes.length).toBeGreaterThan(500);

    const t = convexTest(schema, modules);
    setTestClock(NOW);
    const tokenA = "tok-owner-a-export-1234";
    const tokenB = "tok-owner-b-export-1234";
    const digestA = await sha256Hex(tokenA);
    const digestB = await sha256Hex(tokenB);

    const { poId } = await t.run(async (ctx) => {
      const storeA = await ctx.db.insert("stores", {
        name: "Surya Komputer Lama",
        slug: "surya",
        timezone: "Asia/Jakarta",
        createdAt: NOW,
      });
      const storeB = await ctx.db.insert("stores", {
        name: "Toko Lain",
        slug: "lain",
        timezone: "Asia/Jakarta",
        createdAt: NOW,
      });
      const userA = await ctx.db.insert("users", {
        storeId: storeA,
        email: "a@raksa.test",
        name: "Pemilik A",
        role: "OWNER",
        passwordHash: "hash",
        createdAt: NOW,
      });
      const userB = await ctx.db.insert("users", {
        storeId: storeB,
        email: "b@raksa.test",
        name: "Pemilik B",
        role: "OWNER",
        passwordHash: "hash",
        createdAt: NOW,
      });
      await ctx.db.insert("sessions", {
        storeId: storeA,
        userId: userA,
        tokenDigest: digestA,
        expiresAt: NOW + 86_400_000,
        createdAt: NOW,
      });
      await ctx.db.insert("sessions", {
        storeId: storeB,
        userId: userB,
        tokenDigest: digestB,
        expiresAt: NOW + 86_400_000,
        createdAt: NOW,
      });
      const dealerId = await ctx.db.insert("dealers", {
        storeId: storeA,
        code: "DLR-C",
        name: "Dealer C",
        createdAt: NOW,
      });
      const orderId = await ctx.db.insert("orders", {
        storeId: storeA,
        displayNumber: "RQ-0281",
        customerLabel: "Budi",
        rowVersion: 2,
        deadlineExclusive: NOW + 86_400_000,
        createdAt: NOW,
        updatedAt: NOW,
      });
      const revId = await ctx.db.insert("orderRevisions", {
        storeId: storeA,
        orderId,
        version: 2,
        price: 10_000_000,
        currency: "IDR",
        minimumBps: 600,
        deadlineExclusive: NOW + 86_400_000,
        requirements: {
          productName: "Slim 3",
          minRamGb: 16,
          officeLicense: "OHS permanen",
          warrantyType: "resmi",
          color: "biru",
        },
        negotiableWithConsent: ["color"],
        createdAt: NOW,
      });
      const caseId = await ctx.db.insert("recoveryCases", {
        storeId: storeA,
        orderId,
        baseRevisionId: revId,
        goal: "Pulihkan",
        state: "ISSUED",
        stepsUsed: 3,
        stepBudget: 10,
        createdAt: NOW,
        updatedAt: NOW,
      });
      const offerId = await ctx.db.insert("offers", {
        storeId: storeA,
        dealerId,
        sku: "SIM-16-B",
        productName: "Slim 3",
        condition: "NEW",
        quantity: 1,
        availabilityStatus: "HELD",
        costUnit: 9_200_000,
        costShipping: 100_000,
        costLicense: 0,
        costOther: 0,
        readyAt: NOW + 3_600_000,
        priceExpiresAt: NOW + 12 * 3_600_000,
        claimIds: [],
        version: 1,
        updatedAt: NOW,
      });
      const planId = await ctx.db.insert("plans", {
        storeId: storeA,
        caseId,
        orderId,
        baseRevisionId: revId,
        version: 1,
        offerId,
        offerVersion: 1,
        diff: [],
        claimIds: [],
        snapshot: "{}",
        status: "CONSUMED",
        createdAt: NOW,
      });
      const id = await ctx.db.insert("purchaseOrders", {
        storeId: storeA,
        orderId,
        revisionId: revId,
        planId,
        offerId,
        number: "PO-RQ-0281-V2",
        status: "ISSUED",
        snapshot: JSON.stringify({ storeName: "Surya Komputer Lama", poNumber: "PO-RQ-0281-V2" }),
        issuedAt: NOW,
        updatedAt: NOW,
      });

      // Rename store AFTER PO issuance -> snapshot must preserve historical storeName (R07)
      await ctx.db.patch(storeA, { name: "Surya Komputer Baru" });

      return { poId: id };
    });

    const exp1 = await t.query(api.purchaseOrders.getExport, { sessionToken: tokenA, poId });
    const exp2 = await t.query(api.purchaseOrders.getExport, { sessionToken: tokenA, poId });
    expect(exp1.number).toBe("PO-RQ-0281-V2");
    expect(exp1.snapshot.storeName).toBe("Surya Komputer Lama");
    expect(exp2.number).toBe(exp1.number);

    // Cross-store & unauthenticated export rejected (E13)
    await expect(
      t.query(api.purchaseOrders.getExport, { sessionToken: tokenB, poId }),
    ).rejects.toThrow("NOT_FOUND");
    await expect(
      t.query(api.purchaseOrders.getExport, { sessionToken: "", poId }),
    ).rejects.toThrow("FORBIDDEN");
  });
});
