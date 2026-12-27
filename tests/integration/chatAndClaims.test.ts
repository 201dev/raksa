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

describe("tempel chat, invoice manual historis & koreksi klaim beratribusi (#40)", () => {
  it("menyimpan pesan chat terindeks, invoice historis tanpa klaim stok, dan koreksi klaim dengan supersedesId (E03)", async () => {
    const t = convexTest(schema, modules);
    const NOW = 1_767_000_000_000;
    const token = "tok-owner-chat-claims-1234";
    const tokenDigest = await sha256Hex(token);
    setTestClock(NOW);

    const { storeId, dealerId } = await t.run(async (ctx) => {
      const sId = await ctx.db.insert("stores", {
        name: "Surya Komputer",
        slug: "surya",
        timezone: "Asia/Jakarta",
        createdAt: NOW,
      });
      const uId = await ctx.db.insert("users", {
        storeId: sId,
        email: "owner@surya.test",
        name: "Pemilik",
        role: "OWNER",
        passwordHash: "hash",
        createdAt: NOW,
      });
      await ctx.db.insert("sessions", {
        storeId: sId,
        userId: uId,
        tokenDigest,
        expiresAt: NOW + 86_400_000,
        createdAt: NOW,
      });
      const dId = await ctx.db.insert("dealers", {
        storeId: sId,
        code: "DLR-B",
        name: "Dealer B",
        createdAt: NOW,
      });
      return { storeId: sId, dealerId: dId };
    });

    const chatRes = await t.mutation(api.sources.submitChat, {
      sessionToken: token,
      idempotencyKey: "chat-1",
      dealerId,
      skuScope: "SLIM3",
      title: "Chat Dealer B",
      rawChat: "09:10 Slim 3 yang kemarin 9.2 nett\n09:12 Promo hanya DOS kak",
    });
    expect(chatRes.claimIds).toHaveLength(2);

    // Verify search index hits by storeId + dealerId
    const searchHits = await t.run((ctx) =>
      ctx.db
        .query("claims")
        .withSearchIndex("search_text", (q) =>
          q.search("searchText", "nett").eq("storeId", storeId).eq("dealerId", dealerId),
        )
        .collect(),
    );
    expect(searchHits).toHaveLength(1);
    expect(searchHits[0]?.locator).toBe("pesan 1");

    // Submit historical invoice — must NOT create any offers
    const invRes = await t.mutation(api.sources.submitInvoice, {
      sessionToken: token,
      idempotencyKey: "inv-1",
      dealerId,
      invoiceNumber: "B-008",
      invoiceTime: NOW - 7 * 86_400_000,
      items: [
        {
          skuScope: "SLIM3-16-OHS",
          productName: "Slim 3 16GB",
          officeLicense: "OHS permanen",
          warrantyType: "resmi",
          ramGb: 16,
          unitPrice: 9_200_000,
        },
      ],
    });
    expect(invRes.historicalOnly).toBe(true);
    const offersCount = await t.run(async (ctx) => (await ctx.db.query("offers").collect()).length);
    expect(offersCount).toBe(0);

    // Correct claim -> preserves old claim as SUPERSEDED & links supersedesId
    const originalClaimId = chatRes.claimIds[0]!;
    const corrected = await t.mutation(api.claims.correct, {
      sessionToken: token,
      idempotencyKey: "corr-1",
      claimId: originalClaimId,
      newValue: "Harga Rp9.200.000 belum termasuk lisensi Office",
      reason: "Klarifikasi telepon dengan sales Dealer B",
    });
    expect(corrected.supersededClaimId).toBe(originalClaimId);

    const detail = await t.query(api.claims.get, {
      sessionToken: token,
      claimId: corrected.newClaimId,
    });
    expect(detail.history).toHaveLength(2);
    expect(detail.history[0]?.status).toBe("ACTIVE");
    expect(detail.history[1]?.status).toBe("SUPERSEDED");
  });
});
