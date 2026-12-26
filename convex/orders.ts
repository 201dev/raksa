import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { budget } from "../shared/domain/margin";
import { rankCandidates } from "../shared/domain/evaluator";
import { rupiah, terms } from "../shared/schemas/order";
import type { OfferCandidate, OrderRequirements } from "../shared/schemas/domain";
import { assertStoreScope, requireOwnerSession, sha256Hex } from "./lib/auth";
import { getServerNowMs } from "./lib/clock";
import { raksaError } from "./lib/errors";
import { withIdempotency } from "./lib/idempotency";
import { appendAuditEvent } from "./lib/audit";

const vRequirements = v.object({
  productName: v.string(),
  minRamGb: v.number(),
  officeLicense: v.string(),
  warrantyType: v.string(),
  color: v.string(),
  skuHint: v.optional(v.string()),
  notes: v.optional(v.string()),
});

export const create = mutation({
  args: {
    sessionToken: v.string(),
    idempotencyKey: v.string(),
    displayNumber: v.string(),
    customerLabel: v.string(),
    price: v.number(),
    minimumBps: v.number(),
    expectedStoreDefaultBps: v.optional(v.union(v.number(), v.null())),
    deadlineExclusive: v.number(),
    requirements: vRequirements,
    negotiableWithConsent: v.array(v.string()),
    synthetic: v.optional(v.boolean()),
  },
  returns: v.object({
    orderId: v.id("orders"),
    revisionId: v.id("orderRevisions"),
    version: v.number(),
  }),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const now = getServerNowMs();

    if (args.expectedStoreDefaultBps !== undefined) {
      const store = await ctx.db.get(session.storeId);
      const currentDefault = store?.defaultMinimumBps ?? null;
      if (currentDefault !== args.expectedStoreDefaultBps) {
        throw raksaError(
          "VALIDATION_ERROR",
          "Margin minimum bawaan toko baru saja berubah. Konfirmasi ulang nilai margin sebelum membuat pesanan.",
        );
      }
    }

    const parsedTerms = terms.safeParse({
      price: args.price,
      deposit: 0,
      minimumBps: args.minimumBps,
    });
    if (!parsedTerms.success) {
      throw raksaError("VALIDATION_ERROR", "Periksa kembali harga jual dan target margin minimum.");
    }
    if (!Number.isInteger(args.deadlineExclusive) || args.deadlineExclusive <= now) {
      throw raksaError(
        "VALIDATION_ERROR",
        "Pilih tanggal dan jam batas serah terima yang masih akan datang.",
      );
    }
    if (!args.displayNumber.trim() || !args.customerLabel.trim()) {
      throw raksaError("VALIDATION_ERROR", "Nomor pesanan dan nama pembeli wajib diisi.");
    }

    const digest = await sha256Hex(
      JSON.stringify({
        displayNumber: args.displayNumber.trim(),
        customerLabel: args.customerLabel.trim(),
        price: args.price,
        minimumBps: args.minimumBps,
        deadlineExclusive: args.deadlineExclusive,
        requirements: args.requirements,
        negotiableWithConsent: args.negotiableWithConsent,
      }),
    );

    return withIdempotency(
      ctx,
      {
        storeId: session.storeId,
        actor: `OWNER:${session.userId}`,
        operation: "orders.create",
        key: args.idempotencyKey,
        payloadDigest: digest,
      },
      async () => {
        const dup = await ctx.db
          .query("orders")
          .withIndex("by_store_display_number", (q) =>
            q.eq("storeId", session.storeId).eq("displayNumber", args.displayNumber.trim()),
          )
          .first();
        if (dup) {
          throw raksaError("VALIDATION_ERROR", "Nomor pesanan ini sudah digunakan. Gunakan nomor lain.");
        }

        const orderId = await ctx.db.insert("orders", {
          storeId: session.storeId,
          displayNumber: args.displayNumber.trim(),
          customerLabel: args.customerLabel.trim(),
          rowVersion: 1,
          deadlineExclusive: args.deadlineExclusive,
          synthetic: args.synthetic,
          createdAt: now,
          updatedAt: now,
        });

        const revisionId = await ctx.db.insert("orderRevisions", {
          storeId: session.storeId,
          orderId,
          version: 1,
          price: args.price,
          currency: "IDR",
          minimumBps: args.minimumBps,
          deadlineExclusive: args.deadlineExclusive,
          requirements: args.requirements,
          negotiableWithConsent: args.negotiableWithConsent,
          createdAt: now,
        });

        await ctx.db.patch(orderId, { activeRevisionId: revisionId });

        await appendAuditEvent(ctx, {
          storeId: session.storeId,
          orderId,
          type: "ORDER_CREATED",
          actor: "OWNER",
          actorId: session.userId,
          outcome: "OK",
          payloadDigest: digest,
          resultId: orderId,
        });

        return {
          resultId: orderId,
          result: { orderId, revisionId, version: 1 },
        };
      },
    );
  },
});

export const confirmPayment = mutation({
  args: {
    sessionToken: v.string(),
    idempotencyKey: v.string(),
    orderId: v.id("orders"),
    reference: v.string(),
    amount: v.number(),
    evidenceId: v.optional(v.id("sources")),
    evidenceNote: v.optional(v.string()),
    synthetic: v.optional(v.boolean()),
  },
  returns: v.object({
    paymentId: v.id("payments"),
    totalDeposit: v.number(),
    balance: v.number(),
  }),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const order = assertStoreScope(await ctx.db.get(args.orderId), session.storeId);
    if (!order.activeRevisionId) {
      throw raksaError("NOT_FOUND", "Revisi aktif pesanan tidak ditemukan.");
    }
    const revision = assertStoreScope(await ctx.db.get(order.activeRevisionId), session.storeId);

    const parsedAmount = rupiah.positive().safeParse(args.amount);
    if (!parsedAmount.success || !args.reference.trim()) {
      throw raksaError("VALIDATION_ERROR", "Isi nomor referensi transfer dan nominal DP lebih dari Rp0.");
    }
    if (args.evidenceId) {
      assertStoreScope(await ctx.db.get(args.evidenceId), session.storeId);
    }

    const digest = await sha256Hex(
      JSON.stringify({
        orderId: args.orderId,
        reference: args.reference.trim(),
        amount: args.amount,
        evidenceId: args.evidenceId ?? null,
      }),
    );

    return withIdempotency(
      ctx,
      {
        storeId: session.storeId,
        actor: `OWNER:${session.userId}`,
        operation: "orders.confirmPayment",
        key: args.idempotencyKey,
        payloadDigest: digest,
      },
      async () => {
        const dupRef = await ctx.db
          .query("payments")
          .withIndex("by_store_payment_ref", (q) =>
            q.eq("storeId", session.storeId).eq("reference", args.reference.trim()),
          )
          .first();
        if (dupRef) {
          throw raksaError("VALIDATION_ERROR", "Nomor referensi DP ini sudah tercatat sebelumnya.");
        }

        const existingPayments = await ctx.db
          .query("payments")
          .withIndex("by_store_order", (q) =>
            q.eq("storeId", session.storeId).eq("orderId", order._id),
          )
          .collect();

        const currentDeposit = existingPayments.reduce((sum, p) => sum + p.amount, 0);
        const totalDeposit = currentDeposit + args.amount;
        if (totalDeposit > revision.price) {
          throw raksaError("VALIDATION_ERROR", "Total DP melebihi harga jual pesanan.");
        }

        const paymentId = await ctx.db.insert("payments", {
          storeId: session.storeId,
          orderId: order._id,
          reference: args.reference.trim(),
          amount: args.amount,
          confirmedBy: session.userId,
          evidenceId: args.evidenceId,
          evidenceNote: args.evidenceNote,
          confirmedAt: getServerNowMs(),
          synthetic: args.synthetic,
        });

        await appendAuditEvent(ctx, {
          storeId: session.storeId,
          orderId: order._id,
          type: "PAYMENT_CONFIRMED",
          actor: "OWNER",
          actorId: session.userId,
          outcome: "OK",
          payloadDigest: digest,
          resultId: paymentId,
        });

        const { balance } = budget({
          price: revision.price,
          deposit: totalDeposit,
          minimumBps: revision.minimumBps,
        });

        return {
          resultId: paymentId,
          result: { paymentId, totalDeposit, balance },
        };
      },
    );
  },
});

export const list = query({
  args: { sessionToken: v.string() },
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const now = getServerNowMs();

    const orders = await ctx.db
      .query("orders")
      .withIndex("by_store_deadline", (q) => q.eq("storeId", session.storeId))
      .collect();

    const items = await Promise.all(
      orders.map(async (order) => {
        const revision = order.activeRevisionId
          ? await ctx.db.get(order.activeRevisionId)
          : null;
        const payments = await ctx.db
          .query("payments")
          .withIndex("by_store_order", (q) =>
            q.eq("storeId", session.storeId).eq("orderId", order._id),
          )
          .collect();
        const holds = await ctx.db
          .query("holds")
          .withIndex("by_store_order", (q) =>
            q.eq("storeId", session.storeId).eq("orderId", order._id),
          )
          .collect();

        const activeHoldExpiry = holds
          .filter((h) => h.status === "ACTIVE" && h.expiresAt > now)
          .reduce<number | null>((min, h) => (min === null || h.expiresAt < min ? h.expiresAt : min), null);

        const totalDeposit = payments.reduce((s, p) => s + p.amount, 0);
        const calc = revision
          ? budget({
              price: revision.price,
              deposit: totalDeposit,
              minimumBps: revision.minimumBps,
            })
          : { balance: 0, maxCost: 0 };

        return {
          _id: order._id,
          displayNumber: order.displayNumber,
          customerLabel: order.customerLabel,
          deadlineExclusive: order.deadlineExclusive,
          nearestHoldExpiresAt: activeHoldExpiry,
          rowVersion: order.rowVersion,
          synthetic: order.synthetic ?? false,
          price: revision?.price ?? 0,
          minimumBps: revision?.minimumBps ?? 0,
          totalDeposit,
          balance: calc.balance,
          maxCost: calc.maxCost,
          activeCaseId: order.activeCaseId ?? null,
          activePoId: order.activePoId ?? null,
        };
      }),
    );

    return items.sort((a, b) => {
      if (a.deadlineExclusive !== b.deadlineExclusive) {
        return a.deadlineExclusive - b.deadlineExclusive;
      }
      const holdA = a.nearestHoldExpiresAt ?? Number.MAX_SAFE_INTEGER;
      const holdB = b.nearestHoldExpiresAt ?? Number.MAX_SAFE_INTEGER;
      return holdA - holdB;
    });
  },
});

export const get = query({
  args: { sessionToken: v.string(), orderId: v.id("orders") },
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const now = getServerNowMs();
    const order = assertStoreScope(await ctx.db.get(args.orderId), session.storeId);

    const revisions = await ctx.db
      .query("orderRevisions")
      .withIndex("by_store_order_revision", (q) =>
        q.eq("storeId", session.storeId).eq("orderId", order._id),
      )
      .collect();
    const activeRevision =
      revisions.find((r) => r._id === order.activeRevisionId) ?? revisions[revisions.length - 1] ?? null;

    const payments = await ctx.db
      .query("payments")
      .withIndex("by_store_order", (q) =>
        q.eq("storeId", session.storeId).eq("orderId", order._id),
      )
      .collect();
    const totalDeposit = payments.reduce((sum, p) => sum + p.amount, 0);

    const dealers = await ctx.db
      .query("dealers")
      .withIndex("by_store", (q) => q.eq("storeId", session.storeId))
      .collect();
    const offers = (
      await Promise.all(
        dealers.map((d) =>
          ctx.db
            .query("offers")
            .withIndex("by_store_dealer_time", (q) =>
              q.eq("storeId", session.storeId).eq("dealerId", d._id),
            )
            .collect(),
        ),
      )
    ).flat();
    const holds = await ctx.db
      .query("holds")
      .withIndex("by_store_order", (q) =>
        q.eq("storeId", session.storeId).eq("orderId", order._id),
      )
      .collect();

    let rankedCandidates: ReturnType<typeof rankCandidates> = [];
    if (activeRevision) {
      const req: OrderRequirements = {
        orderId: order._id,
        terms: {
          price: activeRevision.price,
          deposit: totalDeposit,
          minimumBps: activeRevision.minimumBps,
        },
        deadlineExclusive: activeRevision.deadlineExclusive,
        minRamGb: activeRevision.requirements.minRamGb,
        officeLicense: activeRevision.requirements.officeLicense,
        warrantyType: activeRevision.requirements.warrantyType,
        color: activeRevision.requirements.color,
        negotiableWithConsent: activeRevision.negotiableWithConsent,
      };

      const candidates: OfferCandidate[] = offers.map((o) => {
        const matchingHold =
          holds.find((h) => h.offerId === o._id || (h.dealerId === o.dealerId && h.sku === o.sku)) ??
          null;
        return {
          id: o._id,
          dealerId: o.dealerId,
          sku: o.sku,
          availabilityStatus: o.availabilityStatus,
          quantity: o.quantity,
          cost: {
            unit: o.costUnit,
            shipping: o.costShipping,
            license: o.costLicense,
            other: o.costOther,
          },
          ramGb: o.ramGb ?? null,
          officeLicense: o.officeLicense ?? null,
          warrantyType: o.warrantyType ?? null,
          color: o.color ?? null,
          readyAt: o.readyAt,
          priceExpiresAt: o.priceExpiresAt,
          hasConflict: false,
          hasAmbiguousSku: false,
          hold: matchingHold
            ? {
                holdId: matchingHold._id,
                dealerId: matchingHold.dealerId,
                orderId: matchingHold.orderId,
                sku: matchingHold.sku,
                ref: matchingHold.ref,
                quantity: matchingHold.quantity,
                expiresAt: matchingHold.expiresAt,
                status: matchingHold.status,
              }
            : null,
        };
      });

      rankedCandidates = rankCandidates(req, candidates, now);
    }

    return {
      order,
      activeRevision,
      revisions,
      payments,
      totalDeposit,
      candidates: rankedCandidates,
    };
  },
});
