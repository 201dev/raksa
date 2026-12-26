// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../../convex/schema";

const modules = import.meta.glob("../../convex/**/*.ts");

describe("convex/schema.ts (#26)", () => {
  it("memuat seluruh tabel inti, indeks keunikan, dan search index terfilter toko", async () => {
    const t = convexTest(schema, modules);

    const result = await t.run(async (ctx) => {
      const storeA = await ctx.db.insert("stores", {
        name: "Toko A",
        slug: "toko-a",
        timezone: "Asia/Jakarta",
        createdAt: 1_767_000_000_000,
      });
      const storeB = await ctx.db.insert("stores", {
        name: "Toko B",
        slug: "toko-b",
        timezone: "Asia/Jakarta",
        createdAt: 1_767_000_000_000,
      });

      const dealerA = await ctx.db.insert("dealers", {
        storeId: storeA,
        code: "DLR-A",
        name: "Dealer Alpha",
        createdAt: 1_767_000_000_000,
      });
      const dealerB = await ctx.db.insert("dealers", {
        storeId: storeB,
        code: "DLR-B",
        name: "Dealer Beta",
        createdAt: 1_767_000_000_000,
      });

      await ctx.db.insert("sources", {
        storeId: storeA,
        dealerId: dealerA,
        kind: "CHAT",
        title: "Chat Dealer Alpha",
        rawText: "Ready ThinkBook 14 G7 abu-abu office OHS permanen",
        digest: "sha256-a",
        sourceTime: 1_767_000_000_000,
        importedAt: 1_767_000_000_000,
        status: "PARSED",
      });
      await ctx.db.insert("sources", {
        storeId: storeB,
        dealerId: dealerB,
        kind: "CHAT",
        title: "Chat Dealer Beta",
        rawText: "Ready ThinkBook 14 G7 toko lain rahasia",
        digest: "sha256-b",
        sourceTime: 1_767_000_000_000,
        importedAt: 1_767_000_000_000,
        status: "PARSED",
      });

      const hitsA = await ctx.db
        .query("sources")
        .withSearchIndex("search_text", (q) =>
          q.search("rawText", "ThinkBook").eq("storeId", storeA).eq("dealerId", dealerA),
        )
        .collect();

      const offerId = await ctx.db.insert("offers", {
        storeId: storeA,
        dealerId: dealerA,
        sku: "TB14-G7-16-OHS",
        productName: "ThinkBook 14 G7",
        condition: "NEW",
        quantity: 2,
        availabilityStatus: "LISTED",
        costUnit: 9_100_000,
        costShipping: 50_000,
        costLicense: 0,
        costOther: 0,
        readyAt: 1_767_100_000_000,
        priceExpiresAt: 1_767_200_000_000,
        claimIds: [],
        version: 1,
        updatedAt: 1_767_000_000_000,
      });

      const offersBySku = await ctx.db
        .query("offers")
        .withIndex("by_store_sku", (q) => q.eq("storeId", storeA).eq("sku", "TB14-G7-16-OHS"))
        .collect();

      return { hitsA: hitsA.length, hitStoreId: hitsA[0]?.storeId, storeA, offerId, offersBySku: offersBySku.length };
    });

    expect(result.hitsA).toBe(1);
    expect(result.hitStoreId).toBe(result.storeA);
    expect(result.offersBySku).toBe(1);
  });
});
