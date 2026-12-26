import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { evaluatePreDeposit } from "../shared/domain/preDeposit";
import { assertStoreScope, requireOwnerSession, sha256Hex } from "./lib/auth";
import { getServerNowMs } from "./lib/clock";
import { raksaError } from "./lib/errors";
import { withIdempotency } from "./lib/idempotency";
import { appendAuditEvent } from "./lib/audit";

export const listDealers = query({
  args: { sessionToken: v.string() },
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    return ctx.db
      .query("dealers")
      .withIndex("by_store", (q) => q.eq("storeId", session.storeId))
      .collect();
  },
});

export const upsertDealer = mutation({
  args: {
    sessionToken: v.string(),
    idempotencyKey: v.string(),
    code: v.string(),
    name: v.string(),
    contactLabel: v.optional(v.string()),
    notes: v.optional(v.string()),
    synthetic: v.optional(v.boolean()),
  },
  returns: v.id("dealers"),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const code = args.code.trim();
    const name = args.name.trim();
    if (!code || !name) {
      throw raksaError("VALIDATION_ERROR", "Kode dan nama dealer wajib diisi.");
    }

    const digest = await sha256Hex(JSON.stringify({ code, name, contactLabel: args.contactLabel ?? null }));

    return withIdempotency(
      ctx,
      {
        storeId: session.storeId,
        actor: `OWNER:${session.userId}`,
        operation: "offers.upsertDealer",
        key: args.idempotencyKey,
        payloadDigest: digest,
      },
      async () => {
        const existing = await ctx.db
          .query("dealers")
          .withIndex("by_store_code", (q) => q.eq("storeId", session.storeId).eq("code", code))
          .first();

        if (existing) {
          await ctx.db.patch(existing._id, {
            name,
            contactLabel: args.contactLabel,
            notes: args.notes,
          });
          return { resultId: existing._id, result: existing._id };
        }

        const dealerId = await ctx.db.insert("dealers", {
          storeId: session.storeId,
          code,
          name,
          contactLabel: args.contactLabel,
          notes: args.notes,
          synthetic: args.synthetic,
          createdAt: getServerNowMs(),
        });
        return { resultId: dealerId, result: dealerId };
      },
    );
  },
});

export const upsertOffer = mutation({
  args: {
    sessionToken: v.string(),
    idempotencyKey: v.string(),
    dealerId: v.id("dealers"),
    sku: v.string(),
    productName: v.string(),
    condition: v.string(),
    quantity: v.number(),
    availabilityStatus: v.union(
      v.literal("LISTED"),
      v.literal("CONFIRMED"),
      v.literal("HELD"),
      v.literal("EXPIRED"),
      v.literal("UNAVAILABLE"),
    ),
    costUnit: v.union(v.number(), v.null()),
    costShipping: v.union(v.number(), v.null()),
    costLicense: v.union(v.number(), v.null()),
    costOther: v.union(v.number(), v.null()),
    ramGb: v.optional(v.number()),
    officeLicense: v.optional(v.string()),
    warrantyType: v.optional(v.string()),
    color: v.optional(v.string()),
    readyAt: v.union(v.number(), v.null()),
    priceExpiresAt: v.union(v.number(), v.null()),
    claimIds: v.optional(v.array(v.id("claims"))),
    synthetic: v.optional(v.boolean()),
  },
  returns: v.object({ offerId: v.id("offers"), version: v.number() }),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    assertStoreScope(await ctx.db.get(args.dealerId), session.storeId);

    const sku = args.sku.trim();
    if (!sku) {
      throw raksaError("VALIDATION_ERROR", "SKU penawaran wajib diisi.");
    }

    const digest = await sha256Hex(
      JSON.stringify({
        dealerId: args.dealerId,
        sku,
        availabilityStatus: args.availabilityStatus,
        costUnit: args.costUnit,
        costShipping: args.costShipping,
        costLicense: args.costLicense,
        costOther: args.costOther,
        readyAt: args.readyAt,
        priceExpiresAt: args.priceExpiresAt,
      }),
    );

    return withIdempotency(
      ctx,
      {
        storeId: session.storeId,
        actor: `OWNER:${session.userId}`,
        operation: "offers.upsertOffer",
        key: args.idempotencyKey,
        payloadDigest: digest,
      },
      async () => {
        const now = getServerNowMs();
        const existingList = await ctx.db
          .query("offers")
          .withIndex("by_store_sku", (q) => q.eq("storeId", session.storeId).eq("sku", sku))
          .collect();
        const existing = existingList.find((o) => o.dealerId === args.dealerId);

        if (existing) {
          const nextVersion = existing.version + 1;
          await ctx.db.patch(existing._id, {
            productName: args.productName,
            condition: args.condition,
            quantity: args.quantity,
            availabilityStatus: args.availabilityStatus,
            costUnit: args.costUnit,
            costShipping: args.costShipping,
            costLicense: args.costLicense,
            costOther: args.costOther,
            ramGb: args.ramGb,
            officeLicense: args.officeLicense,
            warrantyType: args.warrantyType,
            color: args.color,
            readyAt: args.readyAt,
            priceExpiresAt: args.priceExpiresAt,
            claimIds: args.claimIds ?? existing.claimIds,
            version: nextVersion,
            updatedAt: now,
          });
          return { resultId: existing._id, result: { offerId: existing._id, version: nextVersion } };
        }

        const offerId = await ctx.db.insert("offers", {
          storeId: session.storeId,
          dealerId: args.dealerId,
          sku,
          productName: args.productName,
          condition: args.condition,
          quantity: args.quantity,
          availabilityStatus: args.availabilityStatus,
          costUnit: args.costUnit,
          costShipping: args.costShipping,
          costLicense: args.costLicense,
          costOther: args.costOther,
          ramGb: args.ramGb,
          officeLicense: args.officeLicense,
          warrantyType: args.warrantyType,
          color: args.color,
          readyAt: args.readyAt,
          priceExpiresAt: args.priceExpiresAt,
          claimIds: args.claimIds ?? [],
          version: 1,
          updatedAt: now,
          synthetic: args.synthetic,
        });

        return { resultId: offerId, result: { offerId, version: 1 } };
      },
    );
  },
});

export const recordHold = mutation({
  args: {
    sessionToken: v.string(),
    idempotencyKey: v.string(),
    dealerId: v.id("dealers"),
    offerId: v.optional(v.id("offers")),
    orderId: v.id("orders"),
    sku: v.string(),
    ref: v.string(),
    quantity: v.number(),
    expiresAt: v.number(),
    sourceClaimId: v.optional(v.id("claims")),
  },
  returns: v.id("holds"),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    assertStoreScope(await ctx.db.get(args.dealerId), session.storeId);
    assertStoreScope(await ctx.db.get(args.orderId), session.storeId);
    if (args.offerId) {
      assertStoreScope(await ctx.db.get(args.offerId), session.storeId);
    }
    if (!args.ref.trim() || !args.sku.trim() || args.quantity < 1) {
      throw raksaError("VALIDATION_ERROR", "Lengkapi nomor referensi hold, SKU, dan jumlah unit minimal 1.");
    }

    const digest = await sha256Hex(
      JSON.stringify({
        dealerId: args.dealerId,
        orderId: args.orderId,
        sku: args.sku.trim(),
        ref: args.ref.trim(),
        expiresAt: args.expiresAt,
      }),
    );

    return withIdempotency(
      ctx,
      {
        storeId: session.storeId,
        actor: `OWNER:${session.userId}`,
        operation: "offers.recordHold",
        key: args.idempotencyKey,
        payloadDigest: digest,
      },
      async () => {
        const dupHold = await ctx.db
          .query("holds")
          .withIndex("by_store_dealer_hold_ref", (q) =>
            q
              .eq("storeId", session.storeId)
              .eq("dealerId", args.dealerId)
              .eq("ref", args.ref.trim()),
          )
          .first();
        if (dupHold) {
          throw raksaError("VALIDATION_ERROR", "Nomor referensi hold ini sudah tercatat untuk dealer tersebut.");
        }

        const holdId = await ctx.db.insert("holds", {
          storeId: session.storeId,
          dealerId: args.dealerId,
          offerId: args.offerId,
          orderId: args.orderId,
          sku: args.sku.trim(),
          ref: args.ref.trim(),
          quantity: args.quantity,
          expiresAt: args.expiresAt,
          sourceClaimId: args.sourceClaimId,
          status: "ACTIVE",
          createdAt: getServerNowMs(),
        });

        await appendAuditEvent(ctx, {
          storeId: session.storeId,
          orderId: args.orderId,
          type: "HOLD_RECORDED",
          actor: "OWNER",
          actorId: session.userId,
          outcome: "OK",
          payloadDigest: digest,
          resultId: holdId,
        });

        return { resultId: holdId, result: holdId };
      },
    );
  },
});

// R12: Informative pre-deposit check — never writes orders/payments, never calls LLM, never borrows holds.
export const preview = query({
  args: {
    sessionToken: v.string(),
    offerId: v.id("offers"),
    targetPrice: v.number(),
    minimumBps: v.optional(v.number()),
    deadlineExclusive: v.number(),
    requirements: v.object({
      minRamGb: v.number(),
      officeLicense: v.string(),
      warrantyType: v.string(),
      color: v.string(),
      negotiableWithConsent: v.optional(v.array(v.string())),
    }),
  },
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const now = getServerNowMs();

    const store = await ctx.db.get(session.storeId);
    const effectiveMinimumBps = args.minimumBps ?? store?.defaultMinimumBps;
    if (effectiveMinimumBps === undefined) {
      throw raksaError(
        "VALIDATION_ERROR",
        "Atur margin minimum bawaan toko atau masukkan target margin untuk pemeriksaan awal.",
      );
    }

    const offer = assertStoreScope(await ctx.db.get(args.offerId), session.storeId);
    const claims = (
      await Promise.all(offer.claimIds.map((id) => ctx.db.get(id)))
    ).filter((c): c is NonNullable<typeof c> => Boolean(c && c.storeId === session.storeId));

    const hasConflict = claims.some((c) => c.status === "CONFLICT");

    const result = evaluatePreDeposit(
      {
        targetPrice: args.targetPrice,
        minimumBps: effectiveMinimumBps,
        deadlineExclusive: args.deadlineExclusive,
        minRamGb: args.requirements.minRamGb,
        officeLicense: args.requirements.officeLicense,
        warrantyType: args.requirements.warrantyType,
        color: args.requirements.color,
        negotiableWithConsent: args.requirements.negotiableWithConsent ?? [],
      },
      {
        offerId: offer._id,
        sku: offer.sku,
        condition: offer.condition,
        availabilityStatus: offer.availabilityStatus,
        quantity: offer.quantity,
        cost: {
          unit: offer.costUnit,
          shipping: offer.costShipping,
          license: offer.costLicense,
          other: offer.costOther,
        },
        ramGb: offer.ramGb ?? null,
        officeLicense: offer.officeLicense ?? null,
        warrantyType: offer.warrantyType ?? null,
        color: offer.color ?? null,
        readyAt: offer.readyAt,
        priceExpiresAt: offer.priceExpiresAt,
        hasConflict,
        hasAmbiguousSku: false,
      },
      now,
    );

    return {
      ...result,
      evidenceLocators: claims.map((c) => ({
        claimId: c._id,
        locator: c.locator,
        field: c.field,
        value: c.value,
        status: c.status,
      })),
    };
  },
});
