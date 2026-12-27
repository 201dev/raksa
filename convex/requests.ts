import { computeRequestDigest, buyerDigest } from "./lib/decisions";
import { signalGate } from "./lib/gates";
import { z } from "zod";
import type { Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { action, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { assertStoreScope, requireOwnerSession, sha256Hex } from "./lib/auth";
import { getServerNowMs } from "./lib/clock";
import { raksaError } from "./lib/errors";
import { appendAuditEvent } from "./lib/audit";
import { generateSecureToken, hashToken } from "./lib/tokens";
import {
  buildBuyerPreviewDto,
  buildDealerPreviewDto,
  type BuyerPreviewDto,
  type DealerPreviewDto,
} from "./lib/projections";

declare const process: { env: Record<string, string | undefined> };

const buyerDiff = z
  .array(z.object({ field: z.literal("color"), before: z.string().min(1), after: z.string().min(1) }))
  .length(1);
function readDiff(req: Doc<"requests">) {
  return buyerDiff.parse(JSON.parse(req.diffSnapshot ?? "[]"));
}
async function currentRequest(ctx: QueryCtx, req: Doc<"requests">) {
  const recovery = assertStoreScope(await ctx.db.get(req.caseId), req.storeId);
  const order = assertStoreScope(await ctx.db.get(req.orderId), req.storeId);
  if (
    recovery.orderId !== order._id ||
    recovery.baseRevisionId !== order.activeRevisionId ||
    (order.activeCaseId && order.activeCaseId !== recovery._id) ||
    recovery.pendingRequestId !== req._id ||
    recovery.state !== req.status ||
    recovery.waitEventId !== req.waitEventId
  )
    throw raksaError("STALE_PLAN", "Permintaan tidak lagi aktif.");
  return recovery;
}

export const activateInternal = internalMutation({
  args: {
    sessionToken: v.string(),
    requestId: v.id("requests"),
    tokenDigest: v.string(),
  },
  returns: v.object({
    requestId: v.id("requests"),
    role: v.union(v.literal("DEALER"), v.literal("BUYER")),
    requestVersion: v.number(),
    expiresAt: v.number(),
  }),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const req = assertStoreScope(await ctx.db.get(args.requestId), session.storeId);
    const now = getServerNowMs();

    if (req.status !== "LINK_READY" || req.expiresAt <= now || req.revokedAt !== undefined) {
      throw raksaError("FORBIDDEN", "Permintaan belum disetujui pemilik atau sudah pernah diaktifkan.");
    }

    await currentRequest(ctx, req);
    const digest = await computeRequestDigest(req);
    const decisions = await ctx.db
      .query("decisions")
      .withIndex("by_store_case", (q) => q.eq("storeId", session.storeId).eq("caseId", req.caseId))
      .collect();

    const validApproval = decisions.find(
      (d) =>
        d.requestId === req._id &&
        d.orderId === req.orderId &&
        d.payloadDigest === digest &&
        d.recipient === req.recipient &&
        ["APPROVE_MESSAGE", "APPROVE_HOLD_REQUEST", "APPROVE_CANCELLATION_REQUEST"].includes(d.action) &&
        d.actor === "OWNER" &&
        d.outcome === "APPROVED" &&
        d.targetVersion === req.requestVersion &&
        d.consumedAt === undefined &&
        now < d.expiresAt,
    );

    if (!validApproval) {
      throw raksaError("FORBIDDEN", "Izin pemilik untuk versi draf ini belum ada atau sudah kedaluwarsa.");
    }

    // Revoke any previously active link for the same case so only 1 active request exists in P0.
    const siblingReqs = await ctx.db
      .query("requests")
      .withIndex("by_store_case", (q) => q.eq("storeId", session.storeId).eq("caseId", req.caseId))
      .collect();
    for (const s of siblingReqs) {
      if (s._id !== req._id && s.status === "WAIT_REPLY") {
        await ctx.db.patch(s._id, { status: "REVOKED", revokedAt: now, tokenDigest: undefined });
      }
    }

    await ctx.db.patch(validApproval._id, { consumedAt: now });
    await ctx.db.patch(req._id, {
      tokenDigest: args.tokenDigest,
      status: "WAIT_REPLY",
    });

    await ctx.db.patch(req.caseId, {
      state: "WAIT_REPLY",
      pendingRequestId: req._id,
      nextActor: req.role === "DEALER" ? "DEALER" : "BUYER",
      updatedAt: now,
    });

    await appendAuditEvent(ctx, {
      storeId: session.storeId,
      caseId: req.caseId,
      orderId: req.orderId,
      type: "REQUEST_LINK_ACTIVATED",
      actor: "OWNER",
      actorId: session.userId,
      outcome: "WAIT_REPLY",
      resultId: req._id,
    });

    return {
      requestId: req._id,
      role: req.role,
      requestVersion: req.requestVersion,
      expiresAt: req.expiresAt,
    };
  },
});

export const activate = action({
  args: {
    sessionToken: v.string(),
    requestId: v.id("requests"),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    requestId: Id<"requests">;
    role: "DEALER" | "BUYER";
    requestVersion: number;
    expiresAt: number;
    shareUrl: string;
  }> => {
    const rawToken = generateSecureToken();
    const tokenDigest = await hashToken(rawToken);

    const activated = await ctx.runMutation(internal.requests.activateInternal, {
      sessionToken: args.sessionToken,
      requestId: args.requestId,
      tokenDigest,
    });

    const origin = (process.env.APP_ORIGIN?.trim() || "http://localhost:5173").replace(/\/+$/, "");
    // Returned exactly once to the owner; rawToken is never persisted in DB or audit logs.
    return {
      ...activated,
      shareUrl: `${origin}/r#${rawToken}`,
    };
  },
});

export const previewByDigest = internalQuery({
  args: {
    tokenDigest: v.string(),
    expectedRole: v.optional(v.union(v.literal("DEALER"), v.literal("BUYER"))),
  },
  handler: async (ctx, args): Promise<DealerPreviewDto | BuyerPreviewDto> => {
    const req = await ctx.db
      .query("requests")
      .withIndex("by_token_digest", (q) => q.eq("tokenDigest", args.tokenDigest))
      .first();

    const now = getServerNowMs();
    if (!req || req.revokedAt !== undefined) {
      throw raksaError("NOT_FOUND", "Tautan tidak ditemukan atau sudah dicabut.");
    }
    if (args.expectedRole && req.role !== args.expectedRole) {
      throw raksaError("FORBIDDEN", "Tautan ini tidak berlaku untuk peran tersebut.");
    }
    if (!(now < req.expiresAt)) {
      throw raksaError("EXPIRED", "Tautan ini sudah melewati batas waktu berlaku.");
    }

    const order = await ctx.db.get(req.orderId);
    const revision = order?.activeRevisionId ? await ctx.db.get(order.activeRevisionId) : null;
    if (!order || !revision) {
      throw raksaError("NOT_FOUND", "Data pesanan terkait tidak ditemukan.");
    }

    if (req.status !== "WAIT_REPLY") throw raksaError("FORBIDDEN", "Tautan tidak aktif.");
    await currentRequest(ctx, req);
    if (req.role === "DEALER") {
      const offer = req.offerId ? assertStoreScope(await ctx.db.get(req.offerId), req.storeId) : null;
      return buildDealerPreviewDto({
        requestVersion: req.requestVersion,
        subject: req.subject,
        body: req.body,
        productName: revision.requirements.productName,
        skuHint: offer?.sku ?? revision.requirements.skuHint,
        expiresAt: req.expiresAt,
        status: req.status,
      });
    }

    const payments = await ctx.db
      .query("payments")
      .withIndex("by_store_order", (q) => q.eq("storeId", req.storeId).eq("orderId", order._id))
      .collect();
    const confirmedDeposit = payments.reduce((sum, p) => sum + p.amount, 0);

    const diffs = readDiff(req);
    return buildBuyerPreviewDto({
      requestVersion: req.requestVersion,
      orderDisplayNumber: order.displayNumber,
      sellingPrice: revision.price,
      confirmedDeposit,
      minimumBps: revision.minimumBps,
      deadlineExclusive: revision.deadlineExclusive,
      diffs,
      expiresAt: req.expiresAt,
      status: req.status,
    });
  },
});

export const preview = action({
  args: {
    token: v.string(),
    expectedRole: v.optional(v.union(v.literal("DEALER"), v.literal("BUYER"))),
  },
  handler: async (ctx, args): Promise<DealerPreviewDto | BuyerPreviewDto> => {
    const tokenDigest = await hashToken(args.token);
    return ctx.runQuery(internal.requests.previewByDigest, {
      tokenDigest,
      expectedRole: args.expectedRole,
    });
  },
});

export const recordDealerResponse = internalMutation({
  args: {
    tokenDigest: v.string(),
    requestVersion: v.number(),
    availability: v.string(),
    sku: v.optional(v.string()),
    quantity: v.optional(v.number()),
    costUnit: v.optional(v.union(v.number(), v.null())),
    costShipping: v.optional(v.union(v.number(), v.null())),
    costLicense: v.optional(v.union(v.number(), v.null())),
    readyAt: v.optional(v.union(v.number(), v.null())),
    priceExpiresAt: v.optional(v.number()),
    holdOrderNumber: v.optional(v.string()),
    holdRef: v.optional(v.string()),
    holdUntil: v.optional(v.number()),
    note: v.optional(v.string()),
  },
  returns: v.object({
    responseId: v.id("responses"),
    claimId: v.id("claims"),
    duplicate: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const req = await ctx.db
      .query("requests")
      .withIndex("by_token_digest", (q) => q.eq("tokenDigest", args.tokenDigest))
      .first();

    const now = getServerNowMs();
    if (!req || req.revokedAt !== undefined) {
      throw raksaError("NOT_FOUND", "Tautan konfirmasi tidak valid atau sudah dicabut.");
    }
    if (req.role !== "DEALER") {
      throw raksaError("FORBIDDEN", "Tautan ini bukan untuk balasan dealer.");
    }
    if (req.requestVersion !== args.requestVersion) {
      throw raksaError("STALE_PLAN", "Versi permintaan sudah berubah.");
    }

    const payloadObj = {
      requestVersion: args.requestVersion,
      availability: args.availability,
      sku: args.sku ?? null,
      quantity: args.quantity ?? null,
      costUnit: args.costUnit,
      costShipping: args.costShipping,
      costLicense: args.costLicense,
      readyAt: args.readyAt,
      priceExpiresAt: args.priceExpiresAt ?? null,
      holdOrderNumber: args.holdOrderNumber ?? null,
      holdRef: args.holdRef ?? null,
      holdUntil: args.holdUntil ?? null,
      note: args.note ?? null,
    };
    const payload = JSON.stringify(payloadObj);
    const payloadDigest = await sha256Hex(payload);

    // Idempotent safe receipt on identical retry; reject if payload differs (E05).
    if (req.status === "RESPONDED" || req.consumedAt !== undefined) {
      const existingResp = await ctx.db
        .query("responses")
        .withIndex("by_store_request", (q) => q.eq("storeId", req.storeId).eq("requestId", req._id))
        .first();
      if (existingResp && existingResp.payloadDigest === payloadDigest && existingResp.evidenceId) {
        return {
          responseId: existingResp._id,
          claimId: existingResp.evidenceId,
          duplicate: true,
        };
      }
      throw raksaError("IDEMPOTENCY_CONFLICT", "Permintaan ini sudah dijawab sebelumnya dengan isi berbeda.");
    }

    if (!(now < req.expiresAt)) {
      throw raksaError("EXPIRED", "Batas waktu pengisian tautan sudah berakhir.");
    }

    if (req.status !== "WAIT_REPLY") throw raksaError("FORBIDDEN", "Tautan tidak aktif.");
    const recovery = await currentRequest(ctx, req);
    const dealerId = ctx.db.normalizeId("dealers", req.recipient);
    if (!dealerId || (await ctx.db.get(dealerId))?.storeId !== req.storeId)
      throw raksaError("FORBIDDEN", "Dealer tidak cocok.");
    if (
      !["HELD", "READY", "CONFIRMED", "LISTED", "UNAVAILABLE", "UNKNOWN"].includes(args.availability) ||
      ![args.costUnit, args.costShipping, args.costLicense, args.quantity].every(
        (x) => x == null || (Number.isSafeInteger(x) && x >= 0),
      ) ||
      ![args.readyAt, args.holdUntil, args.priceExpiresAt].every(
        (x) => x == null || (Number.isSafeInteger(x) && x > 0),
      )
    )
      throw raksaError("VALIDATION_ERROR", "Nilai balasan tidak valid.");
    // Dealer replies cannot authorize a message, promise change or PO.
    const sourceId = await ctx.db.insert("sources", {
      storeId: req.storeId,
      dealerId,
      kind: "CHAT",
      title: `Balasan Dealer (${req.subject})`,
      rawText: payload,
      digest: payloadDigest,
      sourceTime: now,
      importedAt: now,
      status: "PARSED",
    });

    const claimId = await ctx.db.insert("claims", {
      storeId: req.storeId,
      sourceId,
      dealerId,
      locator: `respons permintaan v${req.requestVersion}`,
      skuScope: args.sku?.trim() || "GENERAL",
      field: "dealer_reply",
      value: payload,
      validUntil: args.holdUntil,
      status: "ACTIVE",
      searchText: `${args.sku ?? ""} ${args.availability} ${args.note ?? ""}`,
      createdAt: now,
    });

    const order = assertStoreScope(await ctx.db.get(req.orderId), req.storeId);
    const sku = args.sku?.trim();
    const offer = req.offerId ? assertStoreScope(await ctx.db.get(req.offerId), req.storeId) : null;
    if (
      offer &&
      (offer.dealerId !== dealerId ||
        offer.sku !== sku ||
        offer.version !== req.offerVersion ||
        offer.pendingIngestion)
    ) {
      throw raksaError("STALE_PLAN", "SKU atau versi penawaran tidak sesuai permintaan.");
    }
    if (offer) {
      const ref = args.holdRef?.trim();
      const held =
        ref &&
        args.holdOrderNumber?.trim() === order.displayNumber &&
        args.quantity === 1 &&
        args.holdUntil !== undefined &&
        args.holdUntil > now &&
        ["HELD", "READY", "CONFIRMED"].includes(args.availability);
      if (held) {
        const dup = await ctx.db
          .query("holds")
          .withIndex("by_store_dealer_hold_ref", (q) =>
            q.eq("storeId", req.storeId).eq("dealerId", dealerId).eq("ref", ref),
          )
          .first();
        if (dup) throw raksaError("VALIDATION_ERROR", "Referensi reservasi sudah digunakan.");
        await ctx.db.insert("holds", {
          storeId: req.storeId,
          dealerId,
          offerId: offer._id,
          orderId: req.orderId,
          sku: offer.sku,
          ref,
          quantity: 1,
          expiresAt: args.holdUntil!,
          sourceClaimId: claimId,
          status: "ACTIVE",
          createdAt: now,
        });
      }
      await ctx.db.patch(offer._id, {
        availabilityStatus: held
          ? "HELD"
          : args.availability === "UNAVAILABLE"
            ? "UNAVAILABLE"
            : ["READY", "CONFIRMED"].includes(args.availability)
              ? "CONFIRMED"
              : "LISTED",
        quantity: args.quantity ?? offer.quantity,
        costUnit: args.costUnit === undefined ? offer.costUnit : args.costUnit,
        costShipping: args.costShipping === undefined ? offer.costShipping : args.costShipping,
        costLicense: args.costLicense === undefined ? offer.costLicense : args.costLicense,
        readyAt: args.readyAt === undefined ? offer.readyAt : args.readyAt,
        priceExpiresAt:
          args.priceExpiresAt ??
          ([args.costUnit, args.costShipping, args.costLicense].some((x) => x !== undefined)
            ? null
            : offer.priceExpiresAt),
        version: offer.version + 1,
        claimIds: [...offer.claimIds, claimId],
        updatedAt: now,
      });
    }
    const responseId = await ctx.db.insert("responses", {
      storeId: req.storeId,
      requestId: req._id,
      caseId: req.caseId,
      orderId: req.orderId,
      role: "DEALER",
      requestVersion: req.requestVersion,
      payload,
      payloadDigest,
      evidenceId: claimId,
      createdAt: now,
    });

    await ctx.db.patch(req._id, {
      status: "RESPONDED",
      consumedAt: now,
    });

    await signalGate(ctx, recovery, req.role);
    await ctx.db.patch(req.caseId, {
      pendingRequestId: undefined,
      pendingPlanId: undefined,
      state: "INVESTIGATING",
      nextActor: "REZA",
      updatedAt: now,
    });

    await appendAuditEvent(ctx, {
      storeId: req.storeId,
      caseId: req.caseId,
      orderId: req.orderId,
      type: "DEALER_RESPONSE_RECORDED",
      actor: "DEALER",
      evidenceIds: [claimId],
      outcome: "RESPONDED",
      payloadDigest,
      resultId: responseId,
    });

    return { responseId, claimId, duplicate: false };
  },
});

export const respondDealer = action({
  args: {
    token: v.string(),
    requestVersion: v.number(),
    availability: v.string(),
    sku: v.optional(v.string()),
    quantity: v.optional(v.number()),
    costUnit: v.optional(v.union(v.number(), v.null())),
    costShipping: v.optional(v.union(v.number(), v.null())),
    costLicense: v.optional(v.union(v.number(), v.null())),
    readyAt: v.optional(v.union(v.number(), v.null())),
    priceExpiresAt: v.optional(v.number()),
    holdOrderNumber: v.optional(v.string()),
    holdRef: v.optional(v.string()),
    holdUntil: v.optional(v.number()),
    note: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ responseId: Id<"responses">; claimId: Id<"claims">; duplicate: boolean }> => {
    const tokenDigest = await hashToken(args.token);
    const { token: _raw, ...rest } = args;
    return ctx.runMutation(internal.requests.recordDealerResponse, {
      tokenDigest,
      ...rest,
    });
  },
});

export const recordBuyerResponse = internalMutation({
  args: {
    tokenDigest: v.string(),
    requestVersion: v.number(),
    accepted: v.boolean(),
    note: v.optional(v.string()),
  },
  returns: v.object({
    decisionId: v.id("decisions"),
    responseId: v.id("responses"),
    outcome: v.union(v.literal("APPROVED"), v.literal("REJECTED")),
    duplicate: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const req = await ctx.db
      .query("requests")
      .withIndex("by_token_digest", (q) => q.eq("tokenDigest", args.tokenDigest))
      .first();

    const now = getServerNowMs();
    if (!req || req.revokedAt !== undefined) {
      throw raksaError("NOT_FOUND", "Tautan persetujuan tidak valid atau sudah dicabut.");
    }
    if (req.role !== "BUYER") {
      throw raksaError("FORBIDDEN", "Tautan ini bukan untuk persetujuan pembeli.");
    }
    if (req.requestVersion !== args.requestVersion) {
      throw raksaError("STALE_PLAN", "Versi permintaan persetujuan sudah berubah.");
    }

    const outcome: "APPROVED" | "REJECTED" = args.accepted ? "APPROVED" : "REJECTED";
    const payload = JSON.stringify({
      requestVersion: args.requestVersion,
      accepted: args.accepted,
      note: args.note ?? null,
    });
    const payloadDigest = await sha256Hex(payload);

    if (req.status === "RESPONDED" || req.consumedAt !== undefined) {
      const existingResp = await ctx.db
        .query("responses")
        .withIndex("by_store_request", (q) => q.eq("storeId", req.storeId).eq("requestId", req._id))
        .first();
      const existingDec = (
        await ctx.db
          .query("decisions")
          .withIndex("by_store_case", (q) => q.eq("storeId", req.storeId).eq("caseId", req.caseId))
          .collect()
      ).find((d) => d.requestId === req._id && d.actor === "BUYER");

      if (existingResp && existingDec && existingResp.payloadDigest === payloadDigest) {
        return {
          decisionId: existingDec._id,
          responseId: existingResp._id,
          outcome: existingDec.outcome,
          duplicate: true,
        };
      }
      throw raksaError(
        "IDEMPOTENCY_CONFLICT",
        "Persetujuan untuk tautan ini sudah tercatat dengan pilihan berbeda.",
      );
    }

    if (!(now < req.expiresAt)) {
      throw raksaError("EXPIRED", "Batas waktu konfirmasi persetujuan sudah berakhir.");
    }

    // Bind buyer consent strictly to server diffSnapshot; ignore any instructions in optional note.
    if (req.status !== "WAIT_REPLY") throw raksaError("FORBIDDEN", "Tautan tidak aktif.");
    const recovery = await currentRequest(ctx, req);
    const diffDigest = await buyerDigest(recovery.baseRevisionId, readDiff(req));
    const decisionId = await ctx.db.insert("decisions", {
      storeId: req.storeId,
      caseId: req.caseId,
      orderId: req.orderId,
      requestId: req._id,
      actor: "BUYER",
      action: "BUYER_CONSENT",
      targetVersion: req.requestVersion,
      payloadDigest: diffDigest,
      outcome,
      note: args.note,
      expiresAt: now + 24 * 3_600_000,
      createdAt: now,
    });

    const responseId = await ctx.db.insert("responses", {
      storeId: req.storeId,
      requestId: req._id,
      caseId: req.caseId,
      orderId: req.orderId,
      role: "BUYER",
      requestVersion: req.requestVersion,
      payload,
      payloadDigest,
      createdAt: now,
    });

    await ctx.db.patch(req._id, {
      status: "RESPONDED",
      consumedAt: now,
    });

    // Buyer approval NEVER moves case directly to READY; owner still authorizes PO separately (E08).
    await signalGate(ctx, recovery, req.role);
    await ctx.db.patch(req.caseId, {
      pendingRequestId: undefined,
      pendingPlanId: args.accepted ? req.planId : undefined,
      state: "INVESTIGATING",
      nextActor: "REZA",
      updatedAt: now,
    });

    await appendAuditEvent(ctx, {
      storeId: req.storeId,
      caseId: req.caseId,
      orderId: req.orderId,
      type: "BUYER_CONSENT_RECORDED",
      actor: "BUYER",
      outcome,
      payloadDigest: diffDigest,
      resultId: decisionId,
    });

    return { decisionId, responseId, outcome, duplicate: false };
  },
});

export const respondBuyer = action({
  args: {
    token: v.string(),
    requestVersion: v.number(),
    accepted: v.boolean(),
    note: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    decisionId: Id<"decisions">;
    responseId: Id<"responses">;
    outcome: "APPROVED" | "REJECTED";
    duplicate: boolean;
  }> => {
    const tokenDigest = await hashToken(args.token);
    return ctx.runMutation(internal.requests.recordBuyerResponse, {
      tokenDigest,
      requestVersion: args.requestVersion,
      accepted: args.accepted,
      note: args.note,
    });
  },
});
