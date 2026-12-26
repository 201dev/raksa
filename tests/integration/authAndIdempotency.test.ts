// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it } from "vitest";
import schema from "../../convex/schema";
import { assertStoreScope, requireOwnerSession, sha256Hex } from "../../convex/lib/auth";
import { clearTestClock, setTestClock } from "../../convex/lib/clock";
import { withIdempotency } from "../../convex/lib/idempotency";
import { appendAuditEvent } from "../../convex/lib/audit";

const modules = import.meta.glob("../../convex/**/*.ts");

afterEach(() => {
  clearTestClock();
});

describe("auth, isolasi toko, idempotency, audit & server clock (#27)", () => {
  it("menolak sesi kosong, kedaluwarsa tepat di expiresAt, dan akses lintas toko (E13)", async () => {
    const t = convexTest(schema, modules);
    const BASE_NOW = 1_767_000_000_000;
    const EXPIRES_AT = BASE_NOW + 60_000;
    const tokenA = "tok-owner-a-secret-123456";
    const tokenDigestA = await sha256Hex(tokenA);

    setTestClock(BASE_NOW);

    await t.run(async (ctx) => {
      const storeA = await ctx.db.insert("stores", {
        name: "Toko A",
        slug: "toko-a",
        timezone: "Asia/Jakarta",
        createdAt: BASE_NOW,
      });
      const storeB = await ctx.db.insert("stores", {
        name: "Toko B",
        slug: "toko-b",
        timezone: "Asia/Jakarta",
        createdAt: BASE_NOW,
      });
      const ownerA = await ctx.db.insert("users", {
        storeId: storeA,
        email: "a@raksa.test",
        name: "Pemilik A",
        role: "OWNER",
        passwordHash: "hash",
        createdAt: BASE_NOW,
      });
      await ctx.db.insert("sessions", {
        storeId: storeA,
        userId: ownerA,
        tokenDigest: tokenDigestA,
        expiresAt: EXPIRES_AT,
        createdAt: BASE_NOW,
      });

      const orderB = await ctx.db.insert("orders", {
        storeId: storeB,
        displayNumber: "RQ-9999",
        customerLabel: "Pembeli B",
        rowVersion: 1,
        deadlineExclusive: BASE_NOW + 86_400_000,
        createdAt: BASE_NOW,
        updatedAt: BASE_NOW,
      });

      await expect(requireOwnerSession(ctx, "")).rejects.toThrow("FORBIDDEN");

      const session = await requireOwnerSession(ctx, tokenA);
      expect(session.storeId).toBe(storeA);

      const docB = await ctx.db.get(orderB);
      expect(() => assertStoreScope(docB, session.storeId)).toThrow("NOT_FOUND");
      expect(() => assertStoreScope(null, session.storeId)).toThrow("NOT_FOUND");

      // Exact boundary: now === expiresAt must be treated as expired.
      setTestClock(EXPIRES_AT);
      await expect(requireOwnerSession(ctx, tokenA)).rejects.toThrow("FORBIDDEN");
    });
  });

  it("menjamin idempotency retry identik (efek tunggal) & konflik digest berbeda (E11) + audit monoton", async () => {
    const t = convexTest(schema, modules);
    setTestClock(1_767_000_000_000);

    await t.run(async (ctx) => {
      const storeId = await ctx.db.insert("stores", {
        name: "Toko A",
        slug: "toko-a",
        timezone: "Asia/Jakarta",
        createdAt: 1_767_000_000_000,
      });
      const orderId = await ctx.db.insert("orders", {
        storeId,
        displayNumber: "RQ-0281",
        customerLabel: "Budi",
        rowVersion: 1,
        deadlineExclusive: 1_767_100_000_000,
        createdAt: 1_767_000_000_000,
        updatedAt: 1_767_000_000_000,
      });

      let executions = 0;
      const first = await withIdempotency(
        ctx,
        {
          storeId,
          actor: "OWNER:1",
          operation: "orders.confirmPayment",
          key: "dp-ref-01",
          payloadDigest: "digest-abc",
        },
        async () => {
          executions += 1;
          return { resultId: "pay-1", result: { paymentId: "pay-1", amount: 2_000_000 } };
        },
      );

      const retry = await withIdempotency(
        ctx,
        {
          storeId,
          actor: "OWNER:1",
          operation: "orders.confirmPayment",
          key: "dp-ref-01",
          payloadDigest: "digest-abc",
        },
        async () => {
          executions += 1;
          return { resultId: "pay-2", result: { paymentId: "pay-2", amount: 2_000_000 } };
        },
      );

      expect(executions).toBe(1);
      expect(retry).toEqual(first);

      await expect(
        withIdempotency(
          ctx,
          {
            storeId,
            actor: "OWNER:1",
            operation: "orders.confirmPayment",
            key: "dp-ref-01",
            payloadDigest: "digest-DIFFERENT",
          },
          async () => ({ result: { paymentId: "pay-3" } }),
        ),
      ).rejects.toThrow("IDEMPOTENCY_CONFLICT");

      const ev1 = await appendAuditEvent(ctx, {
        storeId,
        orderId,
        type: "ORDER_CREATED",
        actor: "OWNER",
        outcome: "OK",
      });
      const ev2 = await appendAuditEvent(ctx, {
        storeId,
        orderId,
        type: "PAYMENT_CONFIRMED",
        actor: "OWNER",
        outcome: "OK",
      });

      expect(ev1.sequence).toBe(1);
      expect(ev2.sequence).toBe(2);
    });
  });
});
