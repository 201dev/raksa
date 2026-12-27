// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it } from "vitest";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import { computePlanDigest, computeRequestDigest } from "../../convex/approvals";
import { sha256Hex } from "../../convex/lib/auth";
import { clearTestClock, setTestClock } from "../../convex/lib/clock";

const modules = import.meta.glob("../../convex/**/*.ts");

afterEach(() => {
  clearTestClock();
});

describe("approvals.reviseDraft & approvals.decide (#56)", () => {
  it("menggugurkan izin lama saat draf diedit (E05), menolak STALE_PLAN (E09), dan memisahkan izin pesan vs otorisasi PO", async () => {
    const t = convexTest(schema, modules);
    const NOW = 1_767_000_000_000;
    const DEADLINE = NOW + 48 * 3_600_000;
    const token = "tok-owner-approvals-1234";
    const tokenDigest = await sha256Hex(token);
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
        tokenDigest,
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
        },
        negotiableWithConsent: ["color"],
        createdAt: NOW,
      });
      await ctx.db.patch(orderId, { activeRevisionId: revId });

      const caseId = await ctx.db.insert("recoveryCases", {
        storeId,
        orderId,
        baseRevisionId: revId,
        goal: "Pulihkan RQ-0281",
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

      const offerId = await ctx.db.insert("offers", {
        storeId,
        dealerId,
        sku: "SIM-16-B",
        productName: "Slim 3 Biru",
        condition: "NEW",
        quantity: 1,
        availabilityStatus: "HELD",
        costUnit: 9_200_000,
        costShipping: 100_000,
        costLicense: 0,
        costOther: 0,
        color: "biru",
        readyAt: DEADLINE - 3_600_000,
        priceExpiresAt: NOW + 12 * 3_600_000,
        claimIds: [],
        version: 1,
        updatedAt: NOW,
      });

      const planId = await ctx.db.insert("plans", {
        storeId,
        caseId,
        orderId,
        baseRevisionId: revId,
        version: 1,
        offerId,
        offerVersion: 1,
        diff: [{ field: "color", before: "abu-abu", after: "biru", requiresBuyerConsent: true }],
        claimIds: [],
        snapshot: JSON.stringify({ offerId, cost: 9_300_000 }),
        status: "PROPOSED",
        createdAt: NOW,
      });

      return { storeId, dealerId, orderId, caseId, requestId, planId };
    });

    const v1Digest = await computeRequestDigest({
      role: "DEALER",
      recipient: ids.dealerId,
      subject: "Klarifikasi: office_license",
      body: "Apakah Office permanen sudah termasuk?",
      requestVersion: 1,
    });

    const approved = await t.mutation(api.approvals.decide, {
      sessionToken: token,
      idempotencyKey: "dec-msg-1",
      caseId: ids.caseId,
      action: "APPROVE_MESSAGE",
      requestId: ids.requestId,
      expectedVersion: 1,
      payloadDigest: v1Digest,
      outcome: "APPROVED",
    });
    expect(approved.caseState).toBe("LINK_READY");

    // Edit draft -> bumps version to 2 & revokes previous decision
    const revised = await t.mutation(api.approvals.reviseDraft, {
      sessionToken: token,
      idempotencyKey: "rev-1",
      requestId: ids.requestId,
      body: "Apakah Office permanen dan ongkir sudah termasuk?",
    });
    expect(revised.requestVersion).toBe(2);

    // Trying to approve using old v1 version/digest fails with STALE_PLAN
    await expect(
      t.mutation(api.approvals.decide, {
        sessionToken: token,
        idempotencyKey: "dec-stale",
        caseId: ids.caseId,
        action: "APPROVE_MESSAGE",
        requestId: ids.requestId,
        expectedVersion: 1,
        payloadDigest: v1Digest,
        outcome: "APPROVED",
      }),
    ).rejects.toThrow("STALE_PLAN");

    // Authorizing PO for color-change plan without buyer consent is rejected (FORBIDDEN)
    const planDoc = await t.run((ctx) => ctx.db.get(ids.planId));
    const planDigest = await computePlanDigest(planDoc!);
    await expect(
      t.mutation(api.approvals.decide, {
        sessionToken: token,
        idempotencyKey: "dec-po-no-consent",
        caseId: ids.caseId,
        action: "APPROVE_PO",
        planId: ids.planId,
        expectedVersion: 1,
        payloadDigest: planDigest,
        outcome: "APPROVED",
      }),
    ).rejects.toThrow("FORBIDDEN");
  });
});
