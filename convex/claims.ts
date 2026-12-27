import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { assertStoreScope, requireOwnerSession, sha256Hex } from "./lib/auth";
import { getServerNowMs } from "./lib/clock";
import { raksaError } from "./lib/errors";
import { withIdempotency } from "./lib/idempotency";
import { appendAuditEvent } from "./lib/audit";

export const get = query({
  args: {
    sessionToken: v.string(),
    claimId: v.id("claims"),
  },
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const claim = assertStoreScope(await ctx.db.get(args.claimId), session.storeId);
    const source = assertStoreScope(await ctx.db.get(claim.sourceId), session.storeId);

    // Walk superseding history so the Evidence Drawer shows original & corrected claims together.
    const history = [claim];
    let current = claim;
    while (current.supersedesId) {
      const prev = await ctx.db.get(current.supersedesId);
      if (!prev || prev.storeId !== session.storeId) break;
      history.push(prev);
      current = prev;
    }

    const dealer = claim.dealerId ? await ctx.db.get(claim.dealerId) : null;

    return {
      claim,
      source: {
        _id: source._id,
        kind: source.kind,
        title: source.title,
        rawText: source.rawText ?? null,
        sourceTime: source.sourceTime,
        importedAt: source.importedAt,
        status: source.status,
      },
      dealer:
        dealer && dealer.storeId === session.storeId
          ? { _id: dealer._id, code: dealer.code, name: dealer.name }
          : null,
      history,
    };
  },
});

export const correct = mutation({
  args: {
    sessionToken: v.string(),
    idempotencyKey: v.string(),
    claimId: v.id("claims"),
    newValue: v.string(),
    reason: v.string(),
    orderId: v.optional(v.id("orders")),
  },
  returns: v.object({
    newClaimId: v.id("claims"),
    supersededClaimId: v.id("claims"),
  }),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const oldClaim = assertStoreScope(await ctx.db.get(args.claimId), session.storeId);

    if (!args.newValue.trim()) {
      throw raksaError("VALIDATION_ERROR", "Nilai koreksi klaim wajib diisi.");
    }
    if (!args.reason.trim()) {
      throw raksaError("VALIDATION_ERROR", "Alasan koreksi wajib diisi untuk jejak audit.");
    }
    if (args.orderId) {
      assertStoreScope(await ctx.db.get(args.orderId), session.storeId);
    }

    const digest = await sha256Hex(
      JSON.stringify({
        claimId: args.claimId,
        newValue: args.newValue.trim(),
        reason: args.reason.trim(),
      }),
    );

    return withIdempotency(
      ctx,
      {
        storeId: session.storeId,
        actor: `OWNER:${session.userId}`,
        operation: "claims.correct",
        key: args.idempotencyKey,
        payloadDigest: digest,
      },
      async () => {
        const now = getServerNowMs();

        if (oldClaim.status === "SUPERSEDED" || oldClaim.field === "po_cancellation")
          throw raksaError("VALIDATION_ERROR", "Bukti sudah diganti atau membutuhkan konfirmasi baru.");
        // Keep original claim intact in history; mark as SUPERSEDED and link supersedesId.
        await ctx.db.patch(oldClaim._id, { status: "SUPERSEDED" });

        const newClaimId = await ctx.db.insert("claims", {
          storeId: session.storeId,
          sourceId: oldClaim.sourceId,
          dealerId: oldClaim.dealerId,
          locator: `${oldClaim.locator} (koreksi pemilik)`,
          skuScope: oldClaim.skuScope,
          field: oldClaim.field,
          value: args.newValue.trim(),
          validUntil: oldClaim.validUntil,
          status: "ACTIVE",
          supersedesId: oldClaim._id,
          searchText: `${oldClaim.skuScope} ${oldClaim.field} ${args.newValue.trim()}`,
          createdAt: now,
        });

        const affected = await ctx.db
          .query("offers")
          .withIndex("by_store_sku", (q) => q.eq("storeId", session.storeId).eq("sku", oldClaim.skuScope))
          .collect();
        for (const o of affected) {
          if (o.claimIds.includes(oldClaim._id))
            await ctx.db.patch(o._id, { version: o.version + 1, priceExpiresAt: null, updatedAt: now });
        }
        if (args.orderId) {
          const order = await ctx.db.get(args.orderId);
          if (order && order.storeId === session.storeId) {
            await ctx.db.patch(order._id, {
              rowVersion: order.rowVersion + 1,
              updatedAt: now,
            });
          }
        }

        await appendAuditEvent(ctx, {
          storeId: session.storeId,
          orderId: args.orderId,
          type: "CLAIM_CORRECTED",
          actor: "OWNER",
          actorId: session.userId,
          evidenceIds: [oldClaim._id, newClaimId],
          outcome: "OK",
          payloadDigest: digest,
          resultId: newClaimId,
          meta: JSON.stringify({ reason: args.reason.trim() }),
        });

        return {
          resultId: newClaimId,
          result: { newClaimId, supersededClaimId: oldClaim._id },
        };
      },
    );
  },
});
