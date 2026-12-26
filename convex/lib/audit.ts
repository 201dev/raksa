import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { getServerNowMs } from "./clock";

export interface AuditEventInput {
  storeId: Id<"stores">;
  caseId?: Id<"recoveryCases">;
  orderId?: Id<"orders">;
  type: string;
  actor: string;
  actorId?: string;
  evidenceIds?: string[];
  outcome: string;
  payloadDigest?: string;
  resultId?: string;
  meta?: string;
}

export async function appendAuditEvent(
  ctx: MutationCtx,
  input: AuditEventInput,
): Promise<{ eventId: Id<"auditEvents">; sequence: number }> {
  let lastSequence = 0;

  if (input.caseId) {
    const last = await ctx.db
      .query("auditEvents")
      .withIndex("by_store_case_sequence", (q) =>
        q.eq("storeId", input.storeId).eq("caseId", input.caseId),
      )
      .order("desc")
      .first();
    lastSequence = last?.sequence ?? 0;
  } else if (input.orderId) {
    const last = await ctx.db
      .query("auditEvents")
      .withIndex("by_store_order_sequence", (q) =>
        q.eq("storeId", input.storeId).eq("orderId", input.orderId),
      )
      .order("desc")
      .first();
    lastSequence = last?.sequence ?? 0;
  }

  const sequence = lastSequence + 1;
  const eventId = await ctx.db.insert("auditEvents", {
    storeId: input.storeId,
    caseId: input.caseId,
    orderId: input.orderId,
    sequence,
    type: input.type,
    actor: input.actor,
    actorId: input.actorId,
    at: getServerNowMs(),
    evidenceIds: input.evidenceIds ?? [],
    outcome: input.outcome,
    payloadDigest: input.payloadDigest,
    resultId: input.resultId,
    meta: input.meta,
  });

  return { eventId, sequence };
}
