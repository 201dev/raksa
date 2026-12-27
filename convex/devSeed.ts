import { mutation } from "./_generated/server";
import { v } from "convex/values";
import { requireOwnerSession, sha256Hex } from "./lib/auth";
import { getServerNowMs } from "./lib/clock";
import { withIdempotency } from "./lib/idempotency";
import { appendAuditEvent } from "./lib/audit";

export const seedRQ0281 = mutation({
  args: {
    sessionToken: v.string(),
    idempotencyKey: v.string(),
  },
  returns: v.object({
    orderId: v.id("orders"),
    revisionId: v.id("orderRevisions"),
    synthetic: v.literal(true),
  }),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const now = getServerNowMs();
    const deadlineExclusive = now + 72 * 3_600_000;

    const digest = await sha256Hex(`seed-RQ-0281:${session.storeId}`);

    return withIdempotency(
      ctx,
      {
        storeId: session.storeId,
        actor: `OWNER:${session.userId}`,
        operation: "devSeed.seedRQ0281",
        key: args.idempotencyKey,
        payloadDigest: digest,
      },
      async () => {
        const existingOrder = await ctx.db
          .query("orders")
          .withIndex("by_store_display_number", (q) =>
            q.eq("storeId", session.storeId).eq("displayNumber", "RQ-0281"),
          )
          .first();

        if (existingOrder && existingOrder.activeRevisionId) {
          return {
            resultId: existingOrder._id,
            result: {
              orderId: existingOrder._id,
              revisionId: existingOrder.activeRevisionId,
              synthetic: true as const,
            },
          };
        }

        const dealerB = await ctx.db.insert("dealers", {
          storeId: session.storeId,
          code: "DLR-B",
          name: "Dealer B (Sintetis)",
          synthetic: true,
          createdAt: now,
        });
        const dealerC = await ctx.db.insert("dealers", {
          storeId: session.storeId,
          code: "DLR-C",
          name: "Dealer C (Sintetis)",
          synthetic: true,
          createdAt: now,
        });

        const orderId = await ctx.db.insert("orders", {
          storeId: session.storeId,
          displayNumber: "RQ-0281",
          customerLabel: "Pembeli Sintetis #0281",
          rowVersion: 1,
          deadlineExclusive,
          synthetic: true,
          createdAt: now,
          updatedAt: now,
        });

        const revisionId = await ctx.db.insert("orderRevisions", {
          storeId: session.storeId,
          orderId,
          version: 1,
          price: 10_000_000,
          currency: "IDR",
          minimumBps: 600,
          deadlineExclusive,
          requirements: {
            productName: "Laptop 14 inci 16GB OHS",
            minRamGb: 16,
            minSsdGb: 512,
            condition: "NEW",
            officeLicense: "OHS permanen",
            warrantyType: "resmi",
            color: "abu-abu",
            skuHint: "TB14-G7-16-OHS",
          },
          negotiableWithConsent: ["color"],
          createdAt: now,
        });

        await ctx.db.patch(orderId, { activeRevisionId: revisionId });

        await ctx.db.insert("payments", {
          storeId: session.storeId,
          orderId,
          reference: "DP-SYNTH-0281",
          amount: 2_000_000,
          confirmedBy: session.userId,
          evidenceNote: "Data sintetis DP awal",
          confirmedAt: now,
          synthetic: true,
        });

        await ctx.db.insert("offers", {
          storeId: session.storeId,
          dealerId: dealerB,
          sku: "TB14-G7-16-TRIAL",
          productName: "Laptop 14 inci 16GB",
          condition: "NEW",
          quantity: 1,
          availabilityStatus: "LISTED",
          costUnit: 9_200_000,
          costShipping: 0,
          costLicense: 600_000,
          costOther: 0,
          ramGb: 16,
          ssdGb: 512,
          officeLicense: "trial",
          warrantyType: "resmi",
          color: "abu-abu",
          readyAt: deadlineExclusive - 24 * 3_600_000,
          priceExpiresAt: now + 24 * 3_600_000,
          claimIds: [],
          version: 1,
          updatedAt: now,
          synthetic: true,
        });

        const rawText =
          "Penawaran simulasi TB14-G7-16-OHS-BLU Rp9.250.000, kirim Rp50.000, OHS permanen termasuk, tanpa biaya lain.";
        const sourceId = await ctx.db.insert("sources", {
          storeId: session.storeId,
          dealerId: dealerC,
          kind: "CHAT",
          title: "Konfirmasi simulasi",
          rawText,
          digest: await sha256Hex(rawText),
          sourceTime: now,
          importedAt: now,
          status: "PARSED",
          synthetic: true,
        });
        const claimId = await ctx.db.insert("claims", {
          storeId: session.storeId,
          sourceId,
          dealerId: dealerC,
          locator: "1",
          skuScope: "TB14-G7-16-OHS-BLU",
          field: "chat_message",
          value: rawText,
          status: "ACTIVE",
          searchText: rawText,
          createdAt: now,
        });
        await ctx.db.insert("offers", {
          storeId: session.storeId,
          dealerId: dealerC,
          sku: "TB14-G7-16-OHS-BLU",
          productName: "Laptop 14 inci 16GB OHS",
          condition: "NEW",
          quantity: 1,
          availabilityStatus: "CONFIRMED",
          costUnit: 9_250_000,
          costShipping: 50_000,
          costLicense: 0,
          costOther: 0,
          ramGb: 16,
          ssdGb: 512,
          officeLicense: "OHS permanen",
          warrantyType: "resmi",
          color: "biru",
          readyAt: deadlineExclusive - 12 * 3_600_000,
          priceExpiresAt: now + 24 * 3_600_000,
          claimIds: [claimId],
          version: 1,
          updatedAt: now,
          synthetic: true,
        });

        await appendAuditEvent(ctx, {
          storeId: session.storeId,
          orderId,
          type: "SYNTHETIC_SEED_CREATED",
          actor: "OWNER",
          actorId: session.userId,
          outcome: "OK",
          resultId: orderId,
        });

        return {
          resultId: orderId,
          result: { orderId, revisionId, synthetic: true as const },
        };
      },
    );
  },
});
