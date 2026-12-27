import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { components } from "../_generated/api";
import { sendEvent, type EventId } from "@convex-dev/workflow";
import { appendAuditEvent } from "./audit";

export async function signalGate(ctx: MutationCtx, recovery: Doc<"recoveryCases">, actor: string) {
  if (!recovery.waitEventId) return;
  await ctx.db.patch(recovery._id, { waitEventId: undefined });
  await sendEvent(ctx, components.workflow, { id: recovery.waitEventId as EventId, value: actor });
  await appendAuditEvent(ctx, {
    storeId: recovery.storeId,
    orderId: recovery.orderId,
    caseId: recovery._id,
    type: "GATE_SIGNALED",
    actor,
    outcome: "RESUMED",
  });
}
