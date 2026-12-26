import { internalMutation } from "../_generated/server";
import { v } from "convex/values";
import { getServerNowMs } from "../lib/clock";

export const ARILO_PRIMARY_ACCOUNT = "arilo-primary";

export const acquireAriloLock = internalMutation({
  args: {
    holderId: v.string(),
    caseId: v.optional(v.id("recoveryCases")),
    ttlMs: v.optional(v.number()),
  },
  returns: v.object({
    acquired: v.boolean(),
    activeHolderId: v.optional(v.string()),
    expiresAt: v.number(),
  }),
  handler: async (ctx, args) => {
    const now = getServerNowMs();
    const ttlMs = Math.max(5_000, Math.min(args.ttlMs ?? 60_000, 120_000));
    const expiresAt = now + ttlMs;

    const existing = await ctx.db
      .query("ariloLocks")
      .withIndex("by_account_key", (q) => q.eq("accountKey", ARILO_PRIMARY_ACCOUNT))
      .first();

    if (existing && now < existing.expiresAt && existing.holderId !== args.holderId) {
      return {
        acquired: false,
        activeHolderId: existing.holderId,
        expiresAt: existing.expiresAt,
      };
    }

    if (existing) {
      await ctx.db.patch(existing._id, {
        holderId: args.holderId,
        caseId: args.caseId,
        acquiredAt: now,
        expiresAt,
      });
    } else {
      await ctx.db.insert("ariloLocks", {
        accountKey: ARILO_PRIMARY_ACCOUNT,
        holderId: args.holderId,
        caseId: args.caseId,
        acquiredAt: now,
        expiresAt,
      });
    }

    return { acquired: true, expiresAt };
  },
});

export const releaseAriloLock = internalMutation({
  args: { holderId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("ariloLocks")
      .withIndex("by_account_key", (q) => q.eq("accountKey", ARILO_PRIMARY_ACCOUNT))
      .first();

    if (!existing || existing.holderId !== args.holderId) {
      return false;
    }

    await ctx.db.delete(existing._id);
    return true;
  },
});

export const recordAgentRun = internalMutation({
  args: {
    storeId: v.id("stores"),
    caseId: v.id("recoveryCases"),
    correlationId: v.optional(v.string()),
    modelId: v.string(),
    promptVersion: v.string(),
    decisionType: v.string(),
    summary: v.string(),
    evidenceIds: v.array(v.string()),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    totalTokens: v.optional(v.number()),
    estimatedCostIdr: v.optional(v.union(v.number(), v.null())),
    latencyMs: v.number(),
    status: v.union(v.literal("OK"), v.literal("RETRY_SCHEMA"), v.literal("ERROR")),
    errorCode: v.optional(v.string()),
  },
  returns: v.id("agentRuns"),
  handler: async (ctx, args) => {
    return ctx.db.insert("agentRuns", {
      ...args,
      createdAt: getServerNowMs(),
    });
  },
});
