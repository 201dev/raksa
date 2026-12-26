import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { getServerNowMs } from "./clock";
import { raksaError } from "./errors";

export interface IdempotencyParams {
  storeId: Id<"stores">;
  actor: string;
  operation: string;
  key: string;
  payloadDigest: string;
}

export async function withIdempotency<T>(
  ctx: MutationCtx,
  params: IdempotencyParams,
  execute: () => Promise<{ resultId?: string; result: T }>,
): Promise<T> {
  if (!params.key.trim()) {
    throw raksaError("VALIDATION_ERROR", "idempotencyKey wajib diisi.");
  }

  const existing = await ctx.db
    .query("idempotencyKeys")
    .withIndex("by_store_actor_operation_key", (q) =>
      q
        .eq("storeId", params.storeId)
        .eq("actor", params.actor)
        .eq("operation", params.operation)
        .eq("key", params.key),
    )
    .first();

  if (existing) {
    if (existing.payloadDigest !== params.payloadDigest) {
      throw raksaError(
        "IDEMPOTENCY_CONFLICT",
        "Kunci idempotensi yang sama dipakai ulang dengan isi permintaan berbeda.",
      );
    }
    return JSON.parse(existing.resultJson) as T;
  }

  const { resultId, result } = await execute();

  await ctx.db.insert("idempotencyKeys", {
    storeId: params.storeId,
    actor: params.actor,
    operation: params.operation,
    key: params.key,
    payloadDigest: params.payloadDigest,
    resultId,
    resultJson: JSON.stringify(result),
    createdAt: getServerNowMs(),
  });

  return result;
}
