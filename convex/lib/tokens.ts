import { sha256Hex } from "./auth";

export function generateSecureToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function hashToken(rawToken: string): Promise<string> {
  return sha256Hex(rawToken.trim());
}
