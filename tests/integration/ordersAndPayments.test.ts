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

async function setupOwner(t: ReturnType<typeof convexTest>, slug: string, token: string, now: number) {
  const tokenDigest = await sha256Hex(token);
  return t.run(async (ctx) => {
    const storeId = await ctx.db.insert("stores", {
      name: `Toko ${slug}`,
      slug,
      timezone: "Asia/Jakarta",
      createdAt: now,
    });
    const userId = await ctx.db.insert("users", {
      storeId,
      email: `${slug}@raksa.test`,
      name: `Pemilik ${slug}`,
      role: "OWNER",
      passwordHash: "hash",
      createdAt: now,
    });
    await ctx.db.insert("sessions", {
      storeId,
      userId,
      tokenDigest,
      expiresAt: now + 86_400_000,
      createdAt: now,
    });
    return { storeId, userId };
  });
}

describe("orders, payments, offers & devSeed (#30)", () => {
  it("membuat order v1, mencatat DP unik, menolak DP duplikat/berlebih, dan menolak tenggat lampau (E01, E02)", async () => {
    const t = convexTest(schema, modules);
    const NOW = 1_767_000_000_000;
    const DEADLINE = NOW + 48 * 3_600_000;
    const tokenA = "tok-owner-a-orders-123456";
    setTestClock(NOW);
    await setupOwner(t, "a", tokenA, NOW);

    await expect(
      t.mutation(api.orders.create, {
        sessionToken: tokenA,
        idempotencyKey: "bad-deadline",
        displayNumber: "RQ-BAD",
        customerLabel: "Budi",
        price: 10_000_000,
        minimumBps: 600,
        deadlineExclusive: NOW,
        requirements: {
          productName: "Laptop",
          minRamGb: 16,
          officeLicense: "OHS permanen",
          warrantyType: "resmi",
          color: "abu-abu",
        },
        negotiableWithConsent: ["color"],
      }),
    ).rejects.toThrow("VALIDATION_ERROR");

    const created = await t.mutation(api.orders.create, {
      sessionToken: tokenA,
      idempotencyKey: "create-0281",
      displayNumber: "RQ-0281",
      customerLabel: "Budi",
      price: 10_000_000,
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
    });
    expect(created.version).toBe(1);

    await expect(
      t.mutation(api.orders.confirmPayment, {
        sessionToken: tokenA,
        idempotencyKey: "missing",
        orderId: created.orderId,
        reference: "TRF-001",
        amount: 2000000,
      }),
    ).rejects.toThrow("VALIDATION_ERROR");
    const dp = await t.mutation(api.orders.confirmPayment, {
      sessionToken: tokenA,
      idempotencyKey: "dp-1",
      orderId: created.orderId,
      evidenceNote: "Pemeriksaan sintetis",
      reference: "TRF-001",
      amount: 2_000_000,
    });
    expect(dp.totalDeposit).toBe(2_000_000);
    expect(dp.balance).toBe(8_000_000);

    await expect(
      t.mutation(api.orders.confirmPayment, {
        sessionToken: tokenA,
        idempotencyKey: "dp-dup-ref",
        orderId: created.orderId,
        evidenceNote: "Pemeriksaan sintetis",
        reference: "TRF-001",
        amount: 1_000_000,
      }),
    ).rejects.toThrow("VALIDATION_ERROR");

    await expect(
      t.mutation(api.orders.confirmPayment, {
        sessionToken: tokenA,
        idempotencyKey: "dp-over",
        orderId: created.orderId,
        evidenceNote: "Pemeriksaan sintetis",
        reference: "TRF-002",
        amount: 8_000_001,
      }),
    ).rejects.toThrow("VALIDATION_ERROR");

    const dealerId = await t.mutation(api.offers.upsertDealer, {
      sessionToken: tokenA,
      idempotencyKey: "dlr-1",
      code: "DLR-C",
      name: "Dealer C",
    });
    const evidence = await t.mutation(api.sources.submitChat, {
      sessionToken: tokenA,
      idempotencyKey: "chat",
      dealerId,
      skuScope: "TB14-OHS",
      title: "Bukti sintetis",
      rawChat: "TB14-OHS Rp9.200.000 + ongkir Rp100.000, lisensi termasuk, HLD-001 satu unit.",
    });
    const offer = await t.mutation(api.offers.upsertOffer, {
      claimIds: evidence.claimIds,
      sessionToken: tokenA,
      idempotencyKey: "off-1",
      dealerId,
      sku: "TB14-OHS",
      productName: "Laptop 14",
      condition: "NEW",
      quantity: 1,
      availabilityStatus: "HELD",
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
    });
    expect(offer.version).toBe(1);

    await t.mutation(api.offers.recordHold, {
      sessionToken: tokenA,
      sourceClaimId: evidence.claimIds[0]!,
      idempotencyKey: "hold-1",
      dealerId,
      offerId: offer.offerId,
      orderId: created.orderId,
      sku: "TB14-OHS",
      ref: "HLD-001",
      quantity: 1,
      expiresAt: NOW + 6 * 3_600_000,
    });

    await expect(
      t.mutation(api.offers.recordHold, {
        sessionToken: tokenA,
        sourceClaimId: evidence.claimIds[0]!,
        idempotencyKey: "hold-dup",
        dealerId,
        orderId: created.orderId,
        sku: "TB14-OHS",
        ref: "HLD-001",
        quantity: 1,
        expiresAt: NOW + 6 * 3_600_000,
      }),
    ).rejects.toThrow("VALIDATION_ERROR");

    const detail = await t.query(api.orders.get, {
      sessionToken: tokenA,
      orderId: created.orderId,
    });
    expect(detail.candidates).toHaveLength(1);
    expect(detail.candidates[0]?.evaluation.decision).toBe("ELIGIBLE");
  });

  it("mengisolasi seed RQ-0281 dan akses order antar 2 toko (E13)", async () => {
    const t = convexTest(schema, modules);
    const NOW = 1_767_000_000_000;
    const tokenA = "tok-owner-a-seed-123456";
    const tokenB = "tok-owner-b-seed-123456";
    setTestClock(NOW);
    await setupOwner(t, "a", tokenA, NOW);
    await setupOwner(t, "b", tokenB, NOW);

    const seeded = await t.mutation(api.devSeed.seedRQ0281, {
      sessionToken: tokenA,
      idempotencyKey: "seed-a",
    });
    expect(seeded.synthetic).toBe(true);

    const listA = await t.query(api.orders.list, { sessionToken: tokenA });
    const listB = await t.query(api.orders.list, { sessionToken: tokenB });
    expect(listA).toHaveLength(1);
    expect(listA[0]?.synthetic).toBe(true);
    expect(listB).toHaveLength(0);

    await expect(t.query(api.orders.get, { sessionToken: tokenB, orderId: seeded.orderId })).rejects.toThrow(
      "NOT_FOUND",
    );
  });
});
