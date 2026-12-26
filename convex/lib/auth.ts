import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getServerNowMs } from "./clock";
import { raksaError } from "./errors";

export interface OwnerSession {
  storeId: Id<"stores">;
  userId: Id<"users">;
  sessionId: Id<"sessions">;
  userName: string;
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function requireOwnerSession(
  ctx: QueryCtx | MutationCtx,
  sessionToken: string | null | undefined,
): Promise<OwnerSession> {
  if (!sessionToken || sessionToken.trim().length < 16) {
    throw raksaError("FORBIDDEN", "Silakan masuk dengan akun pemilik toko terlebih dahulu.");
  }

  const tokenDigest = await sha256Hex(sessionToken);
  const session = await ctx.db
    .query("sessions")
    .withIndex("by_token_digest", (q) => q.eq("tokenDigest", tokenDigest))
    .first();

  const now = getServerNowMs();
  if (!session || session.revokedAt !== undefined || !(now < session.expiresAt)) {
    throw raksaError("FORBIDDEN", "Sesi Anda sudah berakhir. Silakan masuk kembali.");
  }

  const user = await ctx.db.get(session.userId);
  if (!user || user.role !== "OWNER" || user.storeId !== session.storeId) {
    throw raksaError("FORBIDDEN", "Akun ini tidak memiliki akses ke ruang toko tersebut.");
  }

  return {
    storeId: session.storeId,
    userId: user._id,
    sessionId: session._id,
    userName: user.name,
  };
}

export function assertStoreScope<T extends { storeId: Id<"stores"> }>(
  doc: T | null | undefined,
  storeId: Id<"stores">,
): T {
  // Always return uniform NOT_FOUND so callers cannot probe IDs belonging to other stores.
  if (!doc || doc.storeId !== storeId) {
    throw raksaError("NOT_FOUND", "Data tidak ditemukan.");
  }
  return doc;
}
