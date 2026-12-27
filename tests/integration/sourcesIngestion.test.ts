// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import schema from "../../convex/schema";
import { api, internal } from "../../convex/_generated/api";
import { sha256Hex } from "../../convex/lib/auth";
import { clearTestClock, setTestClock } from "../../convex/lib/clock";
import { MAX_UPLOAD_BYTES } from "../../convex/sources";

const modules = import.meta.glob("../../convex/**/*.ts");

afterEach(() => {
  clearTestClock();
  vi.useRealTimers();
});

async function setupStore(t: ReturnType<typeof convexTest>, slug: string, token: string, now: number) {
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
    const dealerId = await ctx.db.insert("dealers", {
      storeId,
      code: `DLR-${slug}`,
      name: `Dealer ${slug}`,
      createdAt: now,
    });
    return { storeId, userId, dealerId };
  });
}

describe("sources.submit, deduplikasi, validasi PDF/ukuran & isolasi toko (#38)", () => {
  it("mempertahankan kedua bukti SKU ganda, melewatkan harga ambigu dan menolak hasil parser lama", async () => {
    const t = convexTest(schema, modules);
    const now = 1767000000000;
    const { storeId, dealerId } = await setupStore(t, "a", "owner-test-12345678", now);
    const sourceId = await t.run((ctx) =>
      ctx.db.insert("sources", {
        storeId,
        dealerId,
        kind: "XLSX",
        title: "Harga",
        digest: "sample",
        sourceTime: now,
        importedAt: now,
        status: "PENDING",
      }),
    );
    const rows = ["A", "A", "B"].map((sku, i) => ({
      sku,
      locator: String(i),
      productName: "Model",
      condition: "NEW",
      costUnit: 9000000 + i,
      costShipping: 0,
      costLicense: null,
      costOther: null,
      claims: [{ locator: String(i), field: "cost_unit", value: String(9000000 + i) }],
    }));
    const save = () =>
      t.mutation(internal.ingestion.storeClaims.persistParsedXlsx, { storeId, dealerId, sourceId, rows });
    expect(await save()).toEqual({ claimsCreated: 3, offersUpserted: 1 });
    expect(await save()).toEqual({ claimsCreated: 0, offersUpserted: 0 });
    await t.run(async (ctx) => {
      expect((await ctx.db.get(sourceId))?.status).toBe("NEEDS_REVIEW");
      expect(await ctx.db.query("offers").collect()).toMatchObject([
        { sku: "B", availabilityStatus: "LISTED", priceExpiresAt: null },
      ]);
      expect(
        (await ctx.db.query("claims").collect()).filter((c) => c.status === "NEEDS_REVIEW"),
      ).toHaveLength(2);
    });
  });
  it("mengizinkan impor sumber sebelum ada order (R12/E16), mendeteksi duplikat digest (E03), menolak PDF & ukuran > 5MB, serta isolasi toko", async () => {
    const t = convexTest(schema, modules);
    const NOW = 1_767_000_000_000;
    const tokenA = "tok-owner-a-src-123456";
    const tokenB = "tok-owner-b-src-123456";
    setTestClock(NOW);

    const a = await setupStore(t, "a", tokenA, NOW);
    const b = await setupStore(t, "b", tokenB, NOW);

    // Reject PDF in P0
    await expect(
      t.mutation(api.sources.submit, {
        sessionToken: tokenA,
        idempotencyKey: "pdf-reject",
        dealerId: a.dealerId,
        kind: "PDF",
        title: "Pricelist.pdf",
        fileName: "Pricelist.pdf",
        mimeType: "application/pdf",
        rawText: "dummy",
      }),
    ).rejects.toThrow("VALIDATION_ERROR");

    // Reject oversized upload
    await expect(
      t.mutation(api.sources.submit, {
        sessionToken: tokenA,
        idempotencyKey: "oversize",
        dealerId: a.dealerId,
        kind: "XLSX",
        title: "Besar.xlsx",
        fileName: "Besar.xlsx",
        sizeBytes: MAX_UPLOAD_BYTES + 1,
        rawText: "dummy",
      }),
    ).rejects.toThrow("VALIDATION_ERROR");

    vi.useFakeTimers();
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["synthetic"])));
    // Submit valid source without orderId (pre-deposit R12)
    const first = await t.mutation(api.sources.submit, {
      sessionToken: tokenA,
      idempotencyKey: "src-1",
      dealerId: a.dealerId,
      kind: "XLSX",
      title: "Pricelist A",
      fileName: "A.xlsx",
      sizeBytes: 2048,
      digest: "sha256-same-file",
      storageId,
    });
    expect(first.deduplicated).toBe(false);
    expect(first.status).toBe("PENDING");

    // Same digest in same store+dealer deduplicates cleanly
    const dup = await t.mutation(api.sources.submit, {
      sessionToken: tokenA,
      idempotencyKey: "src-2",
      dealerId: a.dealerId,
      kind: "XLSX",
      title: "Pricelist A ulang",
      fileName: "A.xlsx",
      sizeBytes: 2048,
      digest: "sha256-same-file",
      storageId,
    });
    expect(dup.deduplicated).toBe(true);
    expect(dup.sourceId).toBe(first.sourceId);

    await expect(
      t.mutation(api.sources.submit, {
        sessionToken: tokenB,
        idempotencyKey: "reused",
        dealerId: b.dealerId,
        kind: "XLSX",
        title: "Terikat ke toko lain",
        storageId,
      }),
    ).rejects.toThrow("NOT_FOUND");
    // Same digest in different store B is allowed (store-scoped deduplication)
    const storeBRes = await t.mutation(api.sources.submit, {
      sessionToken: tokenB,
      idempotencyKey: "src-b-1",
      dealerId: b.dealerId,
      kind: "XLSX",
      title: "Pricelist B",
      fileName: "B.xlsx",
      sizeBytes: 2048,
      digest: "sha256-same-file",
      storageId: await t.run((ctx) => ctx.storage.store(new Blob(["synthetic"]))),
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await t.run((ctx) => ctx.db.get(first.sourceId)))?.status).toBe("NEEDS_REVIEW");
    expect(storeBRes.deduplicated).toBe(false);

    // Cross-store dealer access rejected
    await expect(
      t.mutation(api.sources.submit, {
        sessionToken: tokenA,
        idempotencyKey: "cross-store",
        dealerId: b.dealerId,
        kind: "CHAT",
        title: "Illegal",
        rawText: "halo",
      }),
    ).rejects.toThrow("NOT_FOUND");
  });
});
