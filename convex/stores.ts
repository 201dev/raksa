import { action, internalMutation, mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { requireOwnerSession } from "./lib/auth";
import { raksaError } from "./lib/errors";
import { appendAuditEvent } from "./lib/audit";

import { internal } from "./_generated/api";
import { generateSecureToken, hashToken } from "./lib/tokens";
import { getServerNowMs } from "./lib/clock";
import type { Id } from "./_generated/dataModel";

declare const process: { env: Record<string, string | undefined> };
const demoAlias = v.union(v.literal("alpha"), v.literal("beta"));
export const loginDemo = action({
  args: { alias: demoAlias, accessKey: v.string() },
  returns: v.object({ sessionToken: v.string(), expiresAt: v.number() }),
  handler: async (ctx, { alias, accessKey }): Promise<{ sessionToken: string; expiresAt: number }> => {
    const configured = alias === "alpha" ? process.env.RAKSA_DEMO_ALPHA_KEY : process.env.RAKSA_DEMO_BETA_KEY;
    if (
      !configured ||
      configured.length < 32 ||
      process.env.RAKSA_DEMO_ALPHA_KEY === process.env.RAKSA_DEMO_BETA_KEY ||
      (await hashToken(accessKey)) !== (await hashToken(configured))
    )
      throw raksaError("FORBIDDEN", "Akses demo tidak tersedia.");
    const sessionToken = generateSecureToken();
    const expiresAt = await ctx.runMutation(internal.stores.createDemoSession, {
      alias,
      tokenDigest: await hashToken(sessionToken),
    });
    return { sessionToken, expiresAt };
  },
});

export const createDemoSession = internalMutation({
  args: { alias: demoAlias, tokenDigest: v.string() },
  returns: v.number(),
  handler: async (ctx, { alias, tokenDigest }) => {
    const now = getServerNowMs();
    const slug = "raksa-demo-" + alias;
    const store = await ctx.db
      .query("stores")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    let storeId: Id<"stores">, userId: Id<"users">;
    if (store) {
      if (!store.demo) throw raksaError("FORBIDDEN", "Ruang ini bukan toko demo.");
      storeId = store._id;
      const owner = await ctx.db
        .query("users")
        .withIndex("by_store", (q) => q.eq("storeId", store._id))
        .unique();
      if (!owner) throw raksaError("NOT_FOUND", "Pemilik demo tidak ditemukan.");
      userId = owner._id;
    } else {
      storeId = await ctx.db.insert("stores", {
        name: "Toko Simulasi " + alias,
        slug,
        demo: true,
        timezone: "Asia/Jakarta",
        defaultMinimumBps: alias === "alpha" ? 600 : 1000,
        createdAt: now,
      });
      userId = await ctx.db.insert("users", {
        storeId,
        email: alias + "@example.invalid",
        name: "Pemilik " + alias,
        role: "OWNER",
        passwordHash: "disabled",
        createdAt: now,
      });
    }
    const expiresAt = now + 8 * 3600000;
    await ctx.db.insert("sessions", { userId, storeId, tokenDigest, expiresAt, createdAt: now });
    return expiresAt;
  },
});

export const logout = mutation({
  args: { sessionToken: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const session = await requireOwnerSession(ctx, args.sessionToken);
    await ctx.db.patch(session.sessionId, { revokedAt: getServerNowMs() });
    return null;
  },
});

export const getPolicy = query({
  args: { sessionToken: v.string() },
  returns: v.object({
    storeId: v.id("stores"),
    name: v.string(),
    timezone: v.string(),
    ownerName: v.string(),
    demo: v.boolean(),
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
      ownerName: session.userName,
      demo: store.demo ?? false,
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
