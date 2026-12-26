import { internalMutation } from "../_generated/server";
import { v } from "convex/values";
import { getServerNowMs } from "../lib/clock";

export const createSpikeFixtures = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = getServerNowMs();
    const deadline = now + 72 * 3_600_000;

    const storeId = await ctx.db.insert("stores", {
      name: "Toko Spike Sintetis",
      slug: `spike-${now}`,
      timezone: "Asia/Jakarta",
      createdAt: now,
    });

    const dealerB = await ctx.db.insert("dealers", {
      storeId,
      code: "DLR-B",
      name: "Dealer B",
      synthetic: true,
      createdAt: now,
    });
    const dealerC = await ctx.db.insert("dealers", {
      storeId,
      code: "DLR-C",
      name: "Dealer C",
      synthetic: true,
      createdAt: now,
    });

    const orderId = await ctx.db.insert("orders", {
      storeId,
      displayNumber: `SPIKE-${now % 10000}`,
      customerLabel: "Pembeli Spike",
      rowVersion: 1,
      deadlineExclusive: deadline,
      synthetic: true,
      createdAt: now,
      updatedAt: now,
    });

    const revId = await ctx.db.insert("orderRevisions", {
      storeId,
      orderId,
      version: 1,
      price: 10_000_000,
      currency: "IDR",
      minimumBps: 600,
      deadlineExclusive: deadline,
      requirements: {
        productName: "Slim 3 14 16GB OHS",
        minRamGb: 16,
        officeLicense: "OHS permanen",
        warrantyType: "resmi",
        color: "abu-abu",
      },
      negotiableWithConsent: ["color"],
      createdAt: now,
    });
    await ctx.db.patch(orderId, { activeRevisionId: revId });

    const caseId = await ctx.db.insert("recoveryCases", {
      storeId,
      orderId,
      baseRevisionId: revId,
      goal: "Cari pengganti Dealer A dengan margin min 6%, RAM 16GB, Office permanen, garansi resmi",
      state: "INVESTIGATING",
      stepsUsed: 0,
      stepBudget: 10,
      createdAt: now,
      updatedAt: now,
    });

    const offerClear = await ctx.db.insert("offers", {
      storeId,
      dealerId: dealerC,
      sku: "SLIM3-16-OHS-GREY",
      productName: "Slim 3 14 16GB OHS",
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
      readyAt: deadline - 24 * 3_600_000,
      priceExpiresAt: now + 24 * 3_600_000,
      claimIds: [],
      version: 1,
      updatedAt: now,
      synthetic: true,
    });

    await ctx.db.insert("holds", {
      storeId,
      dealerId: dealerC,
      offerId: offerClear,
      orderId,
      sku: "SLIM3-16-OHS-GREY",
      ref: `HLD-${now}`,
      quantity: 1,
      expiresAt: now + 12 * 3_600_000,
      status: "ACTIVE",
      createdAt: now,
    });

    const offerB = await ctx.db.insert("offers", {
      storeId,
      dealerId: dealerB,
      sku: "SLIM3-AMBIGU",
      productName: "Slim 3 14",
      condition: "NEW",
      quantity: 1,
      availabilityStatus: "LISTED",
      costUnit: 9_200_000,
      costShipping: null,
      costLicense: null,
      costOther: 0,
      ramGb: 16,
      officeLicense: undefined,
      warrantyType: "resmi",
      color: "abu-abu",
      readyAt: deadline - 24 * 3_600_000,
      priceExpiresAt: now + 24 * 3_600_000,
      claimIds: [],
      version: 1,
      updatedAt: now,
      synthetic: true,
    });

    await ctx.db.insert("sources", {
      storeId,
      dealerId: dealerB,
      kind: "CHAT",
      title: "Chat Dealer B",
      rawText: "Slim 3 yang kemarin 9.2 nett ready kak",
      digest: `chat-b-${now}`,
      sourceTime: now,
      importedAt: now,
      status: "PARSED",
      synthetic: true,
    });

    await ctx.db.insert("sources", {
      storeId,
      dealerId: dealerB,
      kind: "INVOICE",
      title: "Invoice Lama Slim 3",
      rawText: "Invoice lama Slim 3: ada varian 16GB OHS dan varian 16GB trial",
      digest: `inv-b-${now}`,
      sourceTime: now - 7 * 86_400_000,
      importedAt: now,
      status: "PARSED",
      synthetic: true,
    });

    return { storeId, orderId, caseId, dealerB, dealerC, offerClear, offerB };
  },
});

export const applyDealerBReply = internalMutation({
  args: {
    offerB: v.id("offers"),
  },
  handler: async (ctx, args) => {
    const offer = await ctx.db.get(args.offerB);
    if (!offer) return null;
    await ctx.db.patch(args.offerB, {
      costShipping: 0,
      costLicense: 600_000,
      officeLicense: "OHS permanen",
      version: offer.version + 1,
      updatedAt: getServerNowMs(),
    });
    return { newVersion: offer.version + 1 };
  },
});
