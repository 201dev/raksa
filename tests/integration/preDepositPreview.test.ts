// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it } from "vitest";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import { sha256Hex } from "../../convex/lib/auth";
import { clearTestClock, setTestClock } from "../../convex/lib/clock";
import { evaluatePreDeposit } from "../../shared/domain/preDeposit";

const modules = import.meta.glob("../../convex/**/*.ts");

afterEach(() => {
  clearTestClock();
});

describe("R12 pemeriksaan sebelum DP & kebijakan margin toko", () => {
  it("mengembalikan GUGUR, PERLU_KLARIFIKASI (termasuk stok LISTED), dan LOLOS_PEMERIKSAAN_AWAL tanpa status ELIGIBLE", () => {
    const NOW = 1_767_000_000_000;
    const DEADLINE = NOW + 48 * 3_600_000;
    const req = {
      targetPrice: 10_000_000,
      minimumBps: 600,
      deadlineExclusive: DEADLINE,
      minRamGb: 16,
      officeLicense: "OHS permanen",
      warrantyType: "resmi",
      color: "abu-abu",
      negotiableWithConsent: ["color"],
    };

    const listed = evaluatePreDeposit(
      req,
      {
        offerId: "off-1",
        sku: "SLIM3-16-OHS",
        condition: "NEW",
        availabilityStatus: "LISTED",
        quantity: 1,
        cost: { unit: 9_200_000, shipping: 100_000, license: 0, other: 0 },
        ramGb: 16,
        officeLicense: "OHS permanen",
        warrantyType: "resmi",
        color: "abu-abu",
        readyAt: DEADLINE - 3_600_000,
        priceExpiresAt: NOW + 12 * 3_600_000,
        hasConflict: false,
        hasAmbiguousSku: false,
      },
      NOW,
    );
    expect(listed.status).toBe("PERLU_KLARIFIKASI");
    expect(listed.reservationStatus).toBe("LISTED");
    expect(listed.questionsToAsk.length).toBeGreaterThan(0);

    const confirmed = evaluatePreDeposit(
      req,
      {
        offerId: "off-2",
        sku: "SLIM3-16-OHS",
        condition: "NEW",
        availabilityStatus: "CONFIRMED",
        quantity: 1,
        cost: { unit: 9_200_000, shipping: 100_000, license: 0, other: 0 },
        ramGb: 16,
        officeLicense: "OHS permanen",
        warrantyType: "resmi",
        color: "abu-abu",
        readyAt: DEADLINE - 3_600_000,
        priceExpiresAt: NOW + 12 * 3_600_000,
        hasConflict: false,
        hasAmbiguousSku: false,
      },
      NOW,
    );
    expect(confirmed.status).toBe("LOLOS_PEMERIKSAAN_AWAL");
    expect(confirmed.reservationStatus).toBe("CONFIRMED");

    const marginFail = evaluatePreDeposit(
      req,
      {
        offerId: "off-3",
        sku: "SLIM3-16-OHS",
        condition: "NEW",
        availabilityStatus: "CONFIRMED",
        quantity: 1,
        cost: { unit: 9_500_000, shipping: null, license: 0, other: 0 },
        ramGb: 16,
        officeLicense: "OHS permanen",
        warrantyType: "resmi",
        color: "abu-abu",
        readyAt: DEADLINE - 3_600_000,
        priceExpiresAt: NOW + 12 * 3_600_000,
        hasConflict: false,
        hasAmbiguousSku: false,
      },
      NOW,
    );
    expect(marginFail.status).toBe("GUGUR");
    expect(marginFail.reasons).toEqual(["MARGIN_LOW"]);
    expect(marginFail.questionsToAsk).toEqual([]);
  });

  it("offers.preview memakai defaultMinimumBps toko dan menolak orders.create bila default toko berubah", async () => {
    const t = convexTest(schema, modules);
    const NOW = 1_767_000_000_000;
    const DEADLINE = NOW + 48 * 3_600_000;
    const token = "tok-owner-r12-preview-1234";
    const tokenDigest = await sha256Hex(token);
    setTestClock(NOW);

    const { offerId } = await t.run(async (ctx) => {
      const storeId = await ctx.db.insert("stores", {
        name: "Surya Komputer",
        slug: "surya",
        timezone: "Asia/Jakarta",
        createdAt: NOW,
      });
      const userId = await ctx.db.insert("users", {
        storeId,
        email: "owner@surya.test",
        name: "Pemilik Surya",
        role: "OWNER",
        passwordHash: "hash",
        createdAt: NOW,
      });
      await ctx.db.insert("sessions", {
        storeId,
        userId,
        tokenDigest,
        expiresAt: NOW + 86_400_000,
        createdAt: NOW,
      });
      const dealerId = await ctx.db.insert("dealers", {
        storeId,
        code: "DLR-C",
        name: "Dealer C",
        createdAt: NOW,
      });
      const proofSource = await ctx.db.insert("sources", {
        storeId,
        dealerId: dealerId,
        kind: "CHAT",
        title: "Simulasi",
        digest: "test-hold",
        sourceTime: NOW,
        importedAt: NOW,
        status: "PARSED",
      });
      const proofId = await ctx.db.insert("claims", {
        storeId,
        sourceId: proofSource,
        dealerId: dealerId,
        locator: "1",
        skuScope: "SLIM3-16-OHS",
        field: "dealer_reply",
        value: "Penawaran sintetis",
        status: "ACTIVE",
        searchText: "simulasi",
        createdAt: NOW,
      });
      const id = await ctx.db.insert("offers", {
        storeId,
        dealerId,
        sku: "SLIM3-16-OHS",
        productName: "Slim 3",
        condition: "NEW",
        quantity: 1,
        availabilityStatus: "CONFIRMED",
        costUnit: 9_200_000,
        costShipping: 100_000,
        costLicense: 0,
        costOther: 0,
        ramGb: 16,
        officeLicense: "OHS permanen",
        warrantyType: "resmi",
        color: "abu-abu",
        readyAt: DEADLINE - 3_600_000,
        priceExpiresAt: NOW + 12 * 3_600_000,
        claimIds: [proofId],
        version: 1,
        updatedAt: NOW,
      });
      return { offerId: id };
    });

    // Policy not yet set and minimumBps omitted -> rejected
    await expect(
      t.query(api.offers.preview, {
        sessionToken: token,
        offerId,
        targetPrice: 10_000_000,
        deadlineExclusive: DEADLINE,
        requirements: {
          minRamGb: 16,
          officeLicense: "OHS permanen",
          warrantyType: "resmi",
          color: "abu-abu",
        },
      }),
    ).rejects.toThrow("VALIDATION_ERROR");

    await t.mutation(api.stores.updatePolicy, {
      sessionToken: token,
      defaultMinimumBps: 600,
    });

    const previewRes = await t.query(api.offers.preview, {
      sessionToken: token,
      offerId,
      targetPrice: 10_000_000,
      deadlineExclusive: DEADLINE,
      requirements: {
        minRamGb: 16,
        officeLicense: "OHS permanen",
        warrantyType: "resmi",
        color: "abu-abu",
      },
    });
    expect(previewRes.status).toBe("LOLOS_PEMERIKSAAN_AWAL");
    expect(previewRes.maxCost).toBe(9_400_000);

    // Policy changed from 500 (seen by form) to 600 -> orders.create asks confirmation
    await expect(
      t.mutation(api.orders.create, {
        sessionToken: token,
        idempotencyKey: "stale-default",
        displayNumber: "RQ-9001",
        customerLabel: "Budi",
        price: 10_000_000,
        minimumBps: 500,
        expectedStoreDefaultBps: 500,
        deadlineExclusive: DEADLINE,
        requirements: {
          productName: "Slim 3",
          minRamGb: 16,
          officeLicense: "OHS permanen",
          warrantyType: "resmi",
          color: "abu-abu",
        },
        negotiableWithConsent: ["color"],
      }),
    ).rejects.toThrow("VALIDATION_ERROR");
  });
});
