// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it } from "vitest";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import { computeRequestDigest } from "../../convex/approvals";
import { sha256Hex } from "../../convex/lib/auth";
import { clearTestClock, setTestClock } from "../../convex/lib/clock";

const modules = import.meta.glob("../../convex/**/*.ts");

afterEach(() => {
  clearTestClock();
});

describe("alur persetujuan perubahan janji pembeli bebas HPP/margin/dealer (#57)", () => {
  it("menampilkan proyeksi pembeli tanpa HPP/dealer (E13), mencatat BUYER_CONSENT tanpa langsung READY (E08), dan menolak lintas peran", async () => {
    const t = convexTest(schema, modules);
    const NOW = 1_767_000_000_000;
    const DEADLINE = NOW + 48 * 3_600_000;
    const ownerToken = "tok-owner-buyer-consent-1234";
    const ownerDigest = await sha256Hex(ownerToken);
    setTestClock(NOW);

    const diffSnapshot = JSON.stringify([
      { field: "color", before: "abu-abu", after: "biru" },
    ]);

    const ids = await t.run(async (ctx) => {
      const storeId = await ctx.db.insert("stores", {
        name: "Surya Komputer",
        slug: "surya",
        timezone: "Asia/Jakarta",
        createdAt: NOW,
      });
      const userId = await ctx.db.insert("users", {
        storeId,
        email: "owner@surya.test",
        name: "Pemilik",
        role: "OWNER",
        passwordHash: "hash",
        createdAt: NOW,
      });
      await ctx.db.insert("sessions", {
        storeId,
        userId,
        tokenDigest: ownerDigest,
        expiresAt: NOW + 86_400_000,
        createdAt: NOW,
      });
      const orderId = await ctx.db.insert("orders", {
        storeId,
        displayNumber: "RQ-0281",
        customerLabel: "Budi",
        rowVersion: 1,
        deadlineExclusive: DEADLINE,
        createdAt: NOW,
        updatedAt: NOW,
      });
      const revId = await ctx.db.insert("orderRevisions", {
        storeId,
        orderId,
        version: 1,
        price: 10_000_000,
        currency: "IDR",
        minimumBps: 600,
        deadlineExclusive: DEADLINE,
        requirements: {
          productName: "Slim 3",
          minRamGb: 16,
          officeLicense: "OHS permanen",
          warrantyType: "resmi",
          color: "abu-abu",
        },
        negotiableWithConsent: ["color"],
        createdAt: NOW,
      });
      await ctx.db.patch(orderId, { activeRevisionId: revId });
      await ctx.db.insert("payments", {
        storeId,
        orderId,
        reference: "DP-0281",
        amount: 2_000_000,
        confirmedBy: userId,
        confirmedAt: NOW,
      });

      const caseId = await ctx.db.insert("recoveryCases", {
        storeId,
        orderId,
        baseRevisionId: revId,
        goal: "Konfirmasi warna biru",
        state: "WAIT_OWNER",
        stepsUsed: 2,
        stepBudget: 10,
        createdAt: NOW,
        updatedAt: NOW,
      });

      const requestId = await ctx.db.insert("requests", {
        storeId,
        caseId,
        orderId,
        role: "BUYER",
        subject: "Konfirmasi perubahan warna",
        recipient: "Budi",
        requestVersion: 1,
        body: "Apakah warna biru dapat disetujui dengan harga dan spesifikasi tetap?",
        diffSnapshot,
        status: "DRAFT",
        expiresAt: NOW + 86_400_000,
        createdAt: NOW,
      });

      return { caseId, requestId };
    });

    const digest = await computeRequestDigest({
      role: "BUYER",
      recipient: "Budi",
      subject: "Konfirmasi perubahan warna",
      body: "Apakah warna biru dapat disetujui dengan harga dan spesifikasi tetap?",
      requestVersion: 1,
      diffSnapshot,
    });

    await t.mutation(api.approvals.decide, {
      sessionToken: ownerToken,
      idempotencyKey: "approve-buyer-link",
      caseId: ids.caseId,
      action: "APPROVE_MESSAGE",
      requestId: ids.requestId,
      expectedVersion: 1,
      payloadDigest: digest,
      outcome: "APPROVED",
    });

    const activated = await t.action(api.requests.activate, {
      sessionToken: ownerToken,
      requestId: ids.requestId,
    });
    const rawToken = activated.shareUrl.split("#")[1]!;

    // Buyer preview contains selling price, DP, balance, and color diff — ZERO HPP/margin/dealer
    const preview = await t.action(api.requests.preview, {
      token: rawToken,
      expectedRole: "BUYER",
    });
    expect(preview.role).toBe("BUYER");
    const serialized = JSON.stringify(preview);
    expect(serialized).toContain("10000000");
    expect(serialized).toContain("8000000");
    expect(serialized).toContain("biru");
    expect(serialized).not.toContain("minimumBps");
    expect(serialized).not.toContain("costUnit");
    expect(serialized).not.toContain("dealer");

    // Buyer token cannot hit dealer respond endpoint
    await expect(
      t.action(api.requests.respondDealer, {
        token: rawToken,
        requestVersion: 1,
        availability: "READY",
      }),
    ).rejects.toThrow("FORBIDDEN");

    const consent = await t.action(api.requests.respondBuyer, {
      token: rawToken,
      requestVersion: 1,
      accepted: true,
      note: "Setuju warna biru, langsung kirim PO ya",
    });
    expect(consent.outcome).toBe("APPROVED");

    // Case must NOT jump to READY without separate owner PO authorization
    const caseDoc = await t.run((ctx) => ctx.db.get(ids.caseId));
    expect(caseDoc?.state).toBe("INVESTIGATING");
  });
});
