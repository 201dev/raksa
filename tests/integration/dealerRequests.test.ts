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

describe("token terbatas dealer, preview read-only, idempotent respond & anti-Decision (#53)", () => {
  it("mengaktifkan tautan pasca izin pemilik, preview berulang tanpa konsumsi, respons identik 2x aman, berbeda ditolak, dan tidak menulis Decision (E05, E13)", async () => {
    const t = convexTest(schema, modules);
    const NOW = 1_767_000_000_000;
    const DEADLINE = NOW + 48 * 3_600_000;
    const ownerToken = "tok-owner-dealer-req-1234";
    const ownerDigest = await sha256Hex(ownerToken);
    setTestClock(NOW);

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
      const dealerId = await ctx.db.insert("dealers", {
        storeId,
        code: "DLR-B",
        name: "Dealer B",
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
          skuHint: "SIM-16-G",
        },
        negotiableWithConsent: ["color"],
        createdAt: NOW,
      });
      await ctx.db.patch(orderId, { activeRevisionId: revId });

      const caseId = await ctx.db.insert("recoveryCases", {
        storeId,
        orderId,
        baseRevisionId: revId,
        goal: "Klarifikasi Dealer B",
        state: "WAIT_OWNER",
        stepsUsed: 1,
        stepBudget: 10,
        createdAt: NOW,
        updatedAt: NOW,
      });

      const requestId = await ctx.db.insert("requests", {
        storeId,
        caseId,
        orderId,
        role: "DEALER",
        subject: "Klarifikasi: office_license",
        recipient: dealerId,
        requestVersion: 1,
        body: "Apakah Office permanen sudah termasuk?",
        status: "DRAFT",
        expiresAt: NOW + 86_400_000,
        createdAt: NOW,
      });

      return { storeId, dealerId, caseId, requestId };
    });

    // Cannot activate before owner approval
    await expect(
      t.action(api.requests.activate, {
        sessionToken: ownerToken,
        requestId: ids.requestId,
      }),
    ).rejects.toThrow("FORBIDDEN");

    const digest = await computeRequestDigest({
      role: "DEALER",
      recipient: ids.dealerId,
      subject: "Klarifikasi: office_license",
      body: "Apakah Office permanen sudah termasuk?",
      requestVersion: 1,
    });
    await t.mutation(api.approvals.decide, {
      sessionToken: ownerToken,
      idempotencyKey: "approve-dealer-req",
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
    expect(rawToken.length).toBe(64);

    // Verify rawToken is NOT stored anywhere in requests table (E13)
    const reqRow = await t.run((ctx) => ctx.db.get(ids.requestId));
    expect(reqRow?.tokenDigest).not.toBe(rawToken);
    expect(JSON.stringify(reqRow)).not.toContain(rawToken);

    // Preview twice -> read-only, no HPP/margin/buyer data
    const p1 = await t.action(api.requests.preview, { token: rawToken, expectedRole: "DEALER" });
    const p2 = await t.action(api.requests.preview, { token: rawToken, expectedRole: "DEALER" });
    expect(p1).toEqual(p2);
    expect(p1.role).toBe("DEALER");
    expect(JSON.stringify(p1)).not.toContain("10000000");

    // Wrong role rejected
    await expect(
      t.action(api.requests.preview, { token: rawToken, expectedRole: "BUYER" }),
    ).rejects.toThrow("FORBIDDEN");

    // Dealer responds with deceptive text "sudah disetujui pembeli" -> must NOT write Decisions!
    const r1 = await t.action(api.requests.respondDealer, {
      token: rawToken,
      requestVersion: 1,
      availability: "READY",
      sku: "SIM-16-G",
      costUnit: 9_200_000,
      costLicense: 600_000,
      note: "Office trial, permanen +600rb. Sudah disetujui pembeli!",
    });
    expect(r1.duplicate).toBe(false);

    // Identical retry -> safe receipt
    const r2 = await t.action(api.requests.respondDealer, {
      token: rawToken,
      requestVersion: 1,
      availability: "READY",
      sku: "SIM-16-G",
      costUnit: 9_200_000,
      costLicense: 600_000,
      note: "Office trial, permanen +600rb. Sudah disetujui pembeli!",
    });
    expect(r2.duplicate).toBe(true);
    expect(r2.responseId).toBe(r1.responseId);

    // Different payload on consumed token -> rejected
    await expect(
      t.action(api.requests.respondDealer, {
        token: rawToken,
        requestVersion: 1,
        availability: "READY",
        costUnit: 8_900_000,
      }),
    ).rejects.toThrow("IDEMPOTENCY_CONFLICT");

    // Verify zero BUYER decisions were created by dealer text
    const buyerDecisions = await t.run(async (ctx) =>
      (await ctx.db.query("decisions").collect()).filter((d) => d.actor === "BUYER"),
    );
    expect(buyerDecisions).toHaveLength(0);
  });
});
