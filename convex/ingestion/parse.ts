"use node";

import { internalAction } from "../_generated/server";
import { internal } from "../_generated/api";
import { v } from "convex/values";
import { parseXlsxBuffer } from "./xlsxParser";

export const parseSource = internalAction({
  args: {
    storeId: v.id("stores"),
    sourceId: v.id("sources"),
  },
  handler: async (ctx, args): Promise<{ ok: boolean; rowsParsed: number; error?: string }> => {
    const src = await ctx.runQuery(internal.ingestion.storeClaims.getSourceForParse, {
      storeId: args.storeId,
      sourceId: args.sourceId,
    });
    if (!src || !src.dealerId) {
      return { ok: false, rowsParsed: 0, error: "Sumber tidak ditemukan." };
    }
    if (src.kind === "PDF") {
      return { ok: false, rowsParsed: 0, error: "Impor PDF ditolak pada P0." };
    }
    if (src.kind !== "XLSX" || !src.storageId) {
      return { ok: true, rowsParsed: 0 };
    }

    const blob = await ctx.storage.get(src.storageId);
    if (!blob) {
      return { ok: false, rowsParsed: 0, error: "Berkas unggahan tidak ditemukan di storage." };
    }

    const buffer = await blob.arrayBuffer();
    const rows = await parseXlsxBuffer(buffer, src.title);

    await ctx.runMutation(internal.ingestion.storeClaims.persistParsedXlsx, {
      storeId: args.storeId,
      sourceId: args.sourceId,
      dealerId: src.dealerId,
      rows: rows.map((r) => ({
        locator: r.locator,
        sku: r.sku,
        productName: r.productName,
        condition: r.condition,
        costUnit: r.costUnit,
        costShipping: r.costShipping,
        costLicense: r.costLicense,
        costOther: r.costOther,
        ramGb: r.ramGb,
        officeLicense: r.officeLicense,
        warrantyType: r.warrantyType,
        color: r.color,
        claims: r.claims,
      })),
    });

    return { ok: true, rowsParsed: rows.length };
  },
});
