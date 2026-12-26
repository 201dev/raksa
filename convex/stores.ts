import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { requireOwnerSession } from "./lib/auth";
import { raksaError } from "./lib/errors";
import { appendAuditEvent } from "./lib/audit";

export const getPolicy = query({
  args: { sessionToken: v.string() },
  returns: v.object({
    storeId: v.id("stores"),
    name: v.string(),
    timezone: v.string(),
    defaultMinimumBps: v.union(v.number(), v.null()),
  }),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    const store = await ctx.db.get(session.storeId);
    if (!store) {
      throw raksaError("NOT_FOUND", "Data toko tidak ditemukan.");
    }
    return {
      storeId: store._id,
      name: store.name,
      timezone: store.timezone,
      defaultMinimumBps: store.defaultMinimumBps ?? null,
    };
  },
});

export const updatePolicy = mutation({
  args: {
    sessionToken: v.string(),
    defaultMinimumBps: v.number(),
  },
  returns: v.object({
    storeId: v.id("stores"),
    defaultMinimumBps: v.number(),
  }),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    if (
      !Number.isInteger(args.defaultMinimumBps) ||
      args.defaultMinimumBps < 0 ||
      args.defaultMinimumBps > 10_000
    ) {
      throw raksaError("VALIDATION_ERROR", "Margin minimum bawaan harus berada di antara 0% sampai 100%.");
    }

    // Changing store policy only affects future orders; existing orders, revisions, and POs stay untouched.
    await ctx.db.patch(session.storeId, {
      defaultMinimumBps: args.defaultMinimumBps,
    });

    await appendAuditEvent(ctx, {
      storeId: session.storeId,
      type: "STORE_POLICY_UPDATED",
      actor: "OWNER",
      actorId: session.userId,
      outcome: "OK",
      meta: JSON.stringify({ defaultMinimumBps: args.defaultMinimumBps }),
    });

    return {
      storeId: session.storeId,
      defaultMinimumBps: args.defaultMinimumBps,
    };
  },
});
