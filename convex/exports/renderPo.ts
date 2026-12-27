"use node";

import { internalAction } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { v } from "convex/values";
import { buildPoPdfBytes, type PoSnapshotData } from "./poPdfBuilder";

export const renderPo = internalAction({
  args: {
    storeId: v.id("stores"),
    poId: v.id("purchaseOrders"),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ ok: boolean; storageId?: Id<"_storage">; poNumber?: string }> => {
    const po = await ctx.runQuery(internal.purchaseOrders.getSnapshotForExport, {
      storeId: args.storeId,
      poId: args.poId,
    });
    if (!po) {
      return { ok: false };
    }

    const snapshot = JSON.parse(po.snapshot) as PoSnapshotData;
    const pdfBytes = await buildPoPdfBytes(snapshot);
    const storageId = await ctx.storage.store(
      new Blob([pdfBytes as unknown as BlobPart], { type: "application/pdf" }),
    );

    await ctx.runMutation(internal.purchaseOrders.attachExportArtifact, {
      storeId: args.storeId,
      poId: args.poId,
      artifactStorageId: storageId,
    });

    return { ok: true, storageId, poNumber: po.number };
  },
});
