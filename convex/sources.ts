import { mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { splitChatMessages } from "./ingestion/chatParser";
import { assertStoreScope, requireOwnerSession, sha256Hex } from "./lib/auth";
import { getServerNowMs } from "./lib/clock";
import { raksaError } from "./lib/errors";
import { withIdempotency } from "./lib/idempotency";
import { appendAuditEvent } from "./lib/audit";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_XLSX_MIMES = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/octet-stream",
]);

export function validateSourceUpload(params: {
  kind: "XLSX" | "PDF" | "CHAT" | "INVOICE" | "MANUAL";
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
}): void {
  const lowerName = (params.fileName ?? "").trim().toLowerCase();
  const lowerMime = (params.mimeType ?? "").trim().toLowerCase();

  if (params.kind === "PDF" || lowerName.endsWith(".pdf") || lowerMime === "application/pdf") {
    throw raksaError(
      "VALIDATION_ERROR",
      "Impor file PDF belum didukung pada versi ini. Gunakan file Excel (.xlsx), tempel chat, atau catatan invoice.",
    );
  }

  if (params.sizeBytes !== undefined && params.sizeBytes > MAX_UPLOAD_BYTES) {
    throw raksaError("VALIDATION_ERROR", "Ukuran file melebihi batas maksimum 5 MB.");
  }

  if (params.kind === "XLSX") {
    if (lowerName && !lowerName.endsWith(".xlsx")) {
      throw raksaError("VALIDATION_ERROR", "Format file daftar harga harus .xlsx.");
    }
    if (lowerMime && !ALLOWED_XLSX_MIMES.has(lowerMime)) {
      throw raksaError("VALIDATION_ERROR", "Tipe file tidak diizinkan untuk impor Excel (.xlsx).");
    }
  }
}

export const createUploadUrl = mutation({
  args: { sessionToken: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    await requireOwnerSession(ctx, args.sessionToken);
    return ctx.storage.generateUploadUrl();
  },
});

export const submit = mutation({
  args: {
    sessionToken: v.string(),
    idempotencyKey: v.string(),
    dealerId: v.id("dealers"),
    orderId: v.optional(v.id("orders")),
    kind: v.union(
      v.literal("XLSX"),
      v.literal("PDF"),
      v.literal("CHAT"),
      v.literal("INVOICE"),
      v.literal("MANUAL"),
    ),
    title: v.string(),
    storageId: v.optional(v.id("_storage")),
    rawText: v.optional(v.string()),
    fileName: v.optional(v.string()),
    mimeType: v.optional(v.string()),
    sizeBytes: v.optional(v.number()),
    digest: v.optional(v.string()),
    sourceTime: v.optional(v.number()),
    synthetic: v.optional(v.boolean()),
  },
  returns: v.object({
    sourceId: v.id("sources"),
    deduplicated: v.boolean(),
    status: v.union(v.literal("PENDING"), v.literal("PARSED"), v.literal("NEEDS_REVIEW")),
  }),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    assertStoreScope(await ctx.db.get(args.dealerId), session.storeId);

    if (args.orderId) {
      assertStoreScope(await ctx.db.get(args.orderId), session.storeId);
    }

    validateSourceUpload({
      kind: args.kind,
      fileName: args.fileName,
      mimeType: args.mimeType,
      sizeBytes: args.sizeBytes,
    });

    if (!args.title.trim()) {
      throw raksaError("VALIDATION_ERROR", "Judul sumber bukti wajib diisi.");
    }
    if (!args.storageId && !args.rawText?.trim()) {
      throw raksaError("VALIDATION_ERROR", "Sertakan file unggahan atau isi teks sumber.");
    }

    const contentDigest =
      args.digest?.trim() ||
      (await sha256Hex(`${args.kind}:${args.storageId ?? ""}:${args.rawText ?? ""}`));

    const reqDigest = await sha256Hex(
      JSON.stringify({
        dealerId: args.dealerId,
        orderId: args.orderId ?? null,
        kind: args.kind,
        title: args.title.trim(),
        contentDigest,
      }),
    );

    return withIdempotency(
      ctx,
      {
        storeId: session.storeId,
        actor: `OWNER:${session.userId}`,
        operation: "sources.submit",
        key: args.idempotencyKey,
        payloadDigest: reqDigest,
      },
      async () => {
        const existing = await ctx.db
          .query("sources")
          .withIndex("by_store_dealer_digest", (q) =>
            q
              .eq("storeId", session.storeId)
              .eq("dealerId", args.dealerId)
              .eq("digest", contentDigest),
          )
          .first();

        if (existing) {
          return {
            resultId: existing._id,
            result: {
              sourceId: existing._id,
              deduplicated: true,
              status: existing.status,
            },
          };
        }

        const now = getServerNowMs();
        const initialStatus: "PENDING" | "PARSED" | "NEEDS_REVIEW" =
          args.kind === "XLSX" ? "PENDING" : "PARSED";

        const sourceId = await ctx.db.insert("sources", {
          storeId: session.storeId,
          dealerId: args.dealerId,
          kind: args.kind,
          title: args.title.trim(),
          storageId: args.storageId,
          rawText: args.rawText,
          digest: contentDigest,
          sourceTime: args.sourceTime ?? now,
          importedAt: now,
          status: initialStatus,
          synthetic: args.synthetic,
        });

        // Mark affected dealer offers as pendingIngestion & bump version so stale PO approvals cannot race.
        if (args.kind === "XLSX") {
          const dealerOffers = await ctx.db
            .query("offers")
            .withIndex("by_store_dealer_time", (q) =>
              q.eq("storeId", session.storeId).eq("dealerId", args.dealerId),
            )
            .collect();
          for (const offer of dealerOffers) {
            await ctx.db.patch(offer._id, {
              pendingIngestion: true,
              version: offer.version + 1,
              updatedAt: now,
            });
          }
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

        if (args.kind === "XLSX" && args.storageId) {
          await ctx.scheduler.runAfter(0, internal.ingestion.parse.parseSource, {
            storeId: session.storeId,
            sourceId,
          });
        }

        await appendAuditEvent(ctx, {
          storeId: session.storeId,
          orderId: args.orderId,
          type: "SOURCE_SUBMITTED",
          actor: "OWNER",
          actorId: session.userId,
          evidenceIds: [sourceId],
          outcome: initialStatus,
          payloadDigest: contentDigest,
          resultId: sourceId,
        });

        return {
          resultId: sourceId,
          result: {
            sourceId,
            deduplicated: false,
            status: initialStatus,
          },
        };
      },
    );
  },
});

export const listByDealer = query({
  args: {
    sessionToken: v.string(),
    dealerId: v.id("dealers"),
  },
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    assertStoreScope(await ctx.db.get(args.dealerId), session.storeId);
    return ctx.db
      .query("sources")
      .withIndex("by_store_dealer_time", (q) =>
        q.eq("storeId", session.storeId).eq("dealerId", args.dealerId),
      )
      .order("desc")
      .collect();
  },
});

export const submitChat = mutation({
  args: {
    sessionToken: v.string(),
    idempotencyKey: v.string(),
    dealerId: v.id("dealers"),
    skuScope: v.string(),
    title: v.string(),
    rawChat: v.string(),
    sourceTime: v.optional(v.number()),
    synthetic: v.optional(v.boolean()),
  },
  returns: v.object({
    sourceId: v.id("sources"),
    claimIds: v.array(v.id("claims")),
  }),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    assertStoreScope(await ctx.db.get(args.dealerId), session.storeId);

    const messages = splitChatMessages(args.rawChat);
    if (messages.length === 0) {
      throw raksaError("VALIDATION_ERROR", "Tempel isi percakapan dealer terlebih dahulu.");
    }

    const digest = await sha256Hex(`CHAT:${args.dealerId}:${args.rawChat}`);
    return withIdempotency(
      ctx,
      {
        storeId: session.storeId,
        actor: `OWNER:${session.userId}`,
        operation: "sources.submitChat",
        key: args.idempotencyKey,
        payloadDigest: digest,
      },
      async () => {
        const now = getServerNowMs();
        const sourceId = await ctx.db.insert("sources", {
          storeId: session.storeId,
          dealerId: args.dealerId,
          kind: "CHAT",
          title: args.title.trim() || "Tempel Chat Dealer",
          rawText: args.rawChat,
          digest,
          sourceTime: args.sourceTime ?? now,
          importedAt: now,
          status: "PARSED",
          synthetic: args.synthetic,
        });

        const claimIds = [];
        for (const msg of messages) {
          const claimId = await ctx.db.insert("claims", {
            storeId: session.storeId,
            sourceId,
            dealerId: args.dealerId,
            locator: msg.locator,
            skuScope: args.skuScope.trim() || "GENERAL",
            field: "chat_message",
            value: msg.text,
            status: "ACTIVE",
            searchText: `${args.skuScope} ${msg.text}`,
            createdAt: now,
          });
          claimIds.push(claimId);
        }

        await appendAuditEvent(ctx, {
          storeId: session.storeId,
          type: "CHAT_SUBMITTED",
          actor: "OWNER",
          actorId: session.userId,
          evidenceIds: [sourceId, ...claimIds],
          outcome: "PARSED",
          resultId: sourceId,
        });

        return { resultId: sourceId, result: { sourceId, claimIds } };
      },
    );
  },
});

// Historical invoice records never imply current stock availability (R02).
export const submitInvoice = mutation({
  args: {
    sessionToken: v.string(),
    idempotencyKey: v.string(),
    dealerId: v.id("dealers"),
    invoiceNumber: v.string(),
    invoiceTime: v.number(),
    items: v.array(
      v.object({
        skuScope: v.string(),
        productName: v.string(),
        officeLicense: v.optional(v.string()),
        warrantyType: v.optional(v.string()),
        ramGb: v.optional(v.number()),
        unitPrice: v.optional(v.number()),
      }),
    ),
    synthetic: v.optional(v.boolean()),
  },
  returns: v.object({
    sourceId: v.id("sources"),
    claimIds: v.array(v.id("claims")),
    historicalOnly: v.literal(true),
  }),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    assertStoreScope(await ctx.db.get(args.dealerId), session.storeId);
    if (!args.invoiceNumber.trim() || args.items.length === 0) {
      throw raksaError("VALIDATION_ERROR", "Nomor invoice dan minimal satu baris barang wajib diisi.");
    }

    const rawText = args.items
      .map(
        (item, idx) =>
          `invoice ${args.invoiceNumber.trim()} baris ${idx + 1}: ${item.skuScope} ${item.productName} ${item.officeLicense ?? ""} ${item.warrantyType ?? ""}`,
      )
      .join("\n");
    const digest = await sha256Hex(`INVOICE:${args.dealerId}:${args.invoiceNumber}:${rawText}`);

    return withIdempotency(
      ctx,
      {
        storeId: session.storeId,
        actor: `OWNER:${session.userId}`,
        operation: "sources.submitInvoice",
        key: args.idempotencyKey,
        payloadDigest: digest,
      },
      async () => {
        const now = getServerNowMs();
        const sourceId = await ctx.db.insert("sources", {
          storeId: session.storeId,
          dealerId: args.dealerId,
          kind: "INVOICE",
          title: `Invoice ${args.invoiceNumber.trim()}`,
          rawText,
          digest,
          sourceTime: args.invoiceTime,
          importedAt: now,
          status: "PARSED",
          synthetic: args.synthetic,
        });

        const claimIds = [];
        for (let i = 0; i < args.items.length; i += 1) {
          const item = args.items[i]!;
          const locator = `invoice ${args.invoiceNumber.trim()} baris ${i + 1}`;
          const claimId = await ctx.db.insert("claims", {
            storeId: session.storeId,
            sourceId,
            dealerId: args.dealerId,
            locator,
            skuScope: item.skuScope.trim(),
            field: "historical_invoice_item",
            value: JSON.stringify({ ...item, historicalOnly: true }),
            status: "ACTIVE",
            searchText: `${item.skuScope} ${item.productName} ${item.officeLicense ?? ""} ${item.warrantyType ?? ""}`,
            createdAt: now,
          });
          claimIds.push(claimId);
        }

        await appendAuditEvent(ctx, {
          storeId: session.storeId,
          type: "INVOICE_SUBMITTED",
          actor: "OWNER",
          actorId: session.userId,
          evidenceIds: [sourceId, ...claimIds],
          outcome: "PARSED",
          resultId: sourceId,
        });

        return {
          resultId: sourceId,
          result: { sourceId, claimIds, historicalOnly: true as const },
        };
      },
    );
  },
});
