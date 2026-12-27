// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it } from "vitest";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import { sha256Hex } from "../../convex/lib/auth";
import { clearTestClock, setTestClock } from "../../convex/lib/clock";

const modules = import.meta.glob("../../convex/**/*.ts");

afterEach(() => {
  clearTestClock();
});

describe("query proyeksi recoveries.get & allowedActions (#52)", () => {
  it("menghitung allowedActions (canAuthorizePo=false saat PO lama SENT) dan menolak akses lintas toko (E13)", async () => {
    const t = convexTest(schema, modules);
    const NOW = 1_767_000_000_000;
    const DEADLINE = NOW + 48 * 3_600_000;
    const tokenA = "tok-owner-a-obs-123456";
    const tokenB = "tok-owner-b-obs-123456";
    const digestA = await sha256Hex(tokenA);
    const digestB = await sha256Hex(tokenB);
    setTestClock(NOW);

    const { caseId } = await t.run(async (ctx) => {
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
        code: "DLR-A",
        name: "Dealer A",
        createdAt: NOW,
      });
      const orderId = await ctx.db.insert("orders", {
        storeId: storeA,
        displayNumber: "RQ-0281",
        customerLabel: "Budi",
        rowVersion: 1,
        deadlineExclusive: DEADLINE,
        createdAt: NOW,
        updatedAt: NOW,
      });
      const revId = await ctx.db.insert("orderRevisions", {
        storeId: storeA,
        orderId,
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
      const cId = await ctx.db.insert("recoveryCases", {
        storeId: storeA,
        orderId,
        baseRevisionId: revId,
        goal: "Pulihkan RQ-0281",
        state: "WAIT_OWNER",
        stepsUsed: 2,
        stepBudget: 10,
        createdAt: NOW,
        updatedAt: NOW,
      });
      const offerId = await ctx.db.insert("offers", {
        storeId: storeA,
        dealerId,
        sku: "SIM-16-G",
        productName: "Slim 3",
        condition: "NEW",
        quantity: 1,
        availabilityStatus: "HELD",
        costUnit: 9_200_000,
        costShipping: 100_000,
        costLicense: 0,
        costOther: 0,
        readyAt: DEADLINE - 3_600_000,
        priceExpiresAt: NOW + 12 * 3_600_000,
        claimIds: [],
        version: 1,
        updatedAt: NOW,
      });
      const planId = await ctx.db.insert("plans", {
        storeId: storeA,
        caseId: cId,
        orderId,
        baseRevisionId: revId,
        version: 1,
        offerId,
        offerVersion: 1,
        diff: [],
        claimIds: [],
        snapshot: "{}",
        status: "PROPOSED",
        createdAt: NOW,
      });
      // Old PO is still SENT -> must block canAuthorizePo!
      const poId = await ctx.db.insert("purchaseOrders", {
        storeId: storeA,
        orderId,
        revisionId: revId,
        planId,
        offerId,
        number: "PO-001",
        status: "SENT",
        snapshot: "{}",
        issuedAt: NOW - 3_600_000,
        updatedAt: NOW,
      });
      await ctx.db.patch(orderId, { activeRevisionId: revId, activeCaseId: cId, activePoId: poId });

      return { caseId: cId };
    });

    const dto = await t.query(api.recoveries.get, { sessionToken: tokenA, caseId });
    expect(dto.activePoStatus).toBe("SENT");
    expect(dto.allowedActions.canAuthorizePo).toBe(false);
    expect(dto.allowedActions.canVerifyCancellation).toBe(true);

    await expect(
      t.query(api.recoveries.get, { sessionToken: tokenB, caseId }),
    ).rejects.toThrow("NOT_FOUND");
  });
});
