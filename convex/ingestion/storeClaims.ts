import { internalMutation, internalQuery } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { v } from "convex/values";
import { getServerNowMs } from "../lib/clock";

export const getSourceForParse = internalQuery({
  args: {
    storeId: v.id("stores"),
    sourceId: v.id("sources"),
  },
  handler: async (ctx, args) => {
    const src = await ctx.db.get(args.sourceId);
    if (!src || src.storeId !== args.storeId) return null;
    return src;
  },
});

export const persistParsedXlsx = internalMutation({
  args: {
    storeId: v.id("stores"),
    sourceId: v.id("sources"),
    dealerId: v.id("dealers"),
    rows: v.array(
      v.object({
        locator: v.string(),
        sku: v.string(),
        productName: v.string(),
        condition: v.string(),
        costUnit: v.union(v.number(), v.null()),
        costShipping: v.union(v.number(), v.null()),
        costLicense: v.union(v.number(), v.null()),
        costOther: v.union(v.number(), v.null()),
        ramGb: v.optional(v.number()),
        ssdGb: v.optional(v.number()),
        officeLicense: v.optional(v.string()),
        warrantyType: v.optional(v.string()),
        color: v.optional(v.string()),
        claims: v.array(
          v.object({
            locator: v.string(),
            field: v.string(),
            value: v.string(),
          }),
        ),
      }),
    ),
  },
  returns: v.object({ claimsCreated: v.number(), offersUpserted: v.number() }),
  handler: async (ctx, args) => {
    const source = await ctx.db.get(args.sourceId);
    if (
      !source ||
      source.storeId !== args.storeId ||
      source.dealerId !== args.dealerId ||
      source.status !== "PENDING"
    )
      return { claimsCreated: 0, offersUpserted: 0 };
    const now = getServerNowMs();
    let claimsCreated = 0;
    let offersUpserted = 0;

    const counts = new Map<string, number>();
    for (const { sku } of args.rows) counts.set(sku, (counts.get(sku) ?? 0) + 1);
    for (const row of args.rows) {
      const ambiguous = !row.sku || counts.get(row.sku)! > 1;
      const claimIds: Id<"claims">[] = [];
      for (const c of row.claims) {
        const claimId = await ctx.db.insert("claims", {
          storeId: args.storeId,
          sourceId: args.sourceId,
          dealerId: args.dealerId,
          locator: c.locator,
          skuScope: row.sku,
          field: c.field,
          value: c.value,
          status: ambiguous ? "NEEDS_REVIEW" : "ACTIVE",
          searchText: `${row.sku} ${row.productName} ${c.field} ${c.value}`,
          createdAt: now,
        });
        claimIds.push(claimId);
        claimsCreated += 1;
      }

      if (ambiguous) continue;
      const existing = (
        await ctx.db
          .query("offers")
          .withIndex("by_store_sku", (q) => q.eq("storeId", args.storeId).eq("sku", row.sku))
          .collect()
      ).find((o) => o.dealerId === args.dealerId);

      // Pricelist rows are always LISTED, never HELD or CONFIRMED (R02).
      const values = {
        productName: row.productName,
        condition: row.condition,
        availabilityStatus: "LISTED" as const,
        costUnit: row.costUnit,
        costShipping: row.costShipping,
        costLicense: row.costLicense,
        costOther: row.costOther,
        ramGb: row.ramGb,
        ssdGb: row.ssdGb,
        officeLicense: row.officeLicense,
        warrantyType: row.warrantyType,
        color: row.color,
        readyAt: null,
        priceExpiresAt: null,
        claimIds,
        version: (existing?.version ?? 0) + 1,
        pendingIngestion: false,
        updatedAt: now,
      };
      if (existing) await ctx.db.patch(existing._id, values);
      else
        await ctx.db.insert("offers", {
          ...values,
          storeId: args.storeId,
          dealerId: args.dealerId,
          sku: row.sku,
          quantity: 1,
        });
      offersUpserted += 1;
    }

    const offers = await ctx.db
      .query("offers")
      .withIndex("by_store_dealer_time", (q) => q.eq("storeId", args.storeId).eq("dealerId", args.dealerId))
      .collect();
    for (const offer of offers) {
      if (offer.pendingIngestion)
        await ctx.db.patch(offer._id, {
          pendingIngestion: false,
          priceExpiresAt: null,
        });
    }
    await ctx.db.patch(args.sourceId, {
      status: args.rows.length && offersUpserted === args.rows.length ? "PARSED" : "NEEDS_REVIEW",
    });
    return { claimsCreated, offersUpserted };
  },
});
