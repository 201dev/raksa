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
    const now = getServerNowMs();
    let claimsCreated = 0;
    let offersUpserted = 0;

    for (const row of args.rows) {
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
          status: "ACTIVE",
          searchText: `${row.sku} ${row.productName} ${c.field} ${c.value}`,
          createdAt: now,
        });
        claimIds.push(claimId);
        claimsCreated += 1;
      }

      const existing = (
        await ctx.db
          .query("offers")
          .withIndex("by_store_sku", (q) => q.eq("storeId", args.storeId).eq("sku", row.sku))
          .collect()
      ).find((o) => o.dealerId === args.dealerId);

      // Pricelist rows are always LISTED, never HELD or CONFIRMED (R02).
      if (existing) {
        await ctx.db.patch(existing._id, {
          productName: row.productName,
          condition: row.condition,
          availabilityStatus: "LISTED",
          costUnit: row.costUnit,
          costShipping: row.costShipping,
          costLicense: row.costLicense,
          costOther: row.costOther,
          ramGb: row.ramGb,
          officeLicense: row.officeLicense,
          warrantyType: row.warrantyType,
          color: row.color,
          claimIds: [...existing.claimIds, ...claimIds],
          version: existing.version + 1,
          pendingIngestion: false,
          updatedAt: now,
        });
      } else {
        await ctx.db.insert("offers", {
          storeId: args.storeId,
          dealerId: args.dealerId,
          sku: row.sku,
          productName: row.productName,
          condition: row.condition,
          quantity: 1,
          availabilityStatus: "LISTED",
          costUnit: row.costUnit,
          costShipping: row.costShipping,
          costLicense: row.costLicense,
          costOther: row.costOther,
          ramGb: row.ramGb,
          officeLicense: row.officeLicense,
          warrantyType: row.warrantyType,
          color: row.color,
          readyAt: null,
          priceExpiresAt: null,
          claimIds,
          version: 1,
          pendingIngestion: false,
          updatedAt: now,
        });
      }
      offersUpserted += 1;
    }

    await ctx.db.patch(args.sourceId, { status: "PARSED" });
    return { claimsCreated, offersUpserted };
  },
});
