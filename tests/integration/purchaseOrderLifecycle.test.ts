// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it } from "vitest";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import { sha256Hex } from "../../convex/lib/auth";
import { clearTestClock, setTestClock } from "../../convex/lib/clock";

const modules = import.meta.glob("../../convex/**/*.ts");

afterEach(() => {
  clearTestClock();
});

describe("purchaseOrders.verifyCancellation & purchaseOrders.recordStatus (#60)", () => {
  it("mencatat status manual tanpa PO ganda, menolak nomor PO salah, mengeskalasi bila barang sudah terkirim, dan mengizinkan CANCELLED sah (E10)", async () => {
    const t = convexTest(schema, modules);
    const NOW = 1_767_000_000_000;
    const DEADLINE = NOW + 48 * 3_600_000;
    const token = "tok-owner-po-life-1234";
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
        code: "DLR-A",
        name: "Dealer A",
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
      const caseId = await ctx.db.insert("recoveryCases", {
        storeId,
        orderId,
        baseRevisionId: revId,
        goal: "Pulihkan RQ-0281",
        state: "INVESTIGATING",
        stepsUsed: 1,
        stepBudget: 10,
        createdAt: NOW,
        updatedAt: NOW,
      });
      const offerId = await ctx.db.insert("offers", {
        storeId,
        dealerId,
        sku: "SIM-16-G",
        productName: "Slim 3",
        condition: "NEW",
        quantity: 1,
        availabilityStatus: "UNAVAILABLE",
        costUnit: 9_200_000,
        costShipping: 0,
        costLicense: 0,
        costOther: 0,
        readyAt: null,
        priceExpiresAt: null,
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
        diff: [],
        claimIds: [],
        snapshot: "{}",
        status: "CONSUMED",
        createdAt: NOW,
      });
      const poId = await ctx.db.insert("purchaseOrders", {
        storeId,
        orderId,
        revisionId: revId,
        planId,
        offerId,
        number: "PO-A-1",
        status: "ISSUED",
        snapshot: "{}",
        issuedAt: NOW - 3_600_000,
        updatedAt: NOW,
      });
      await ctx.db.patch(orderId, { activeRevisionId: revId, activeCaseId: caseId, activePoId: poId });

      const srcId = await ctx.db.insert("sources", {
        storeId,
        dealerId,
        kind: "CHAT",
        title: "Konfirmasi Batal PO-A-1",
        rawText: "PO-A-1 resmi dibatalkan, belum dikirim.",
        digest: "cancel-1",
        sourceTime: NOW,
        importedAt: NOW,
        status: "PARSED",
      });
      const evidenceId = await ctx.db.insert("claims", {
        storeId,
        sourceId: srcId,
        dealerId,
        locator: "pesan 1",
        skuScope: "SIM-16-G",
        field: "po_cancellation",
        value: "PO-A-1 dibatalkan",
        status: "ACTIVE",
        searchText: "PO-A-1 dibatalkan",
        createdAt: NOW,
      });
      return { poId, caseId, evidenceId };
    });

    // Record SENT -> UNKNOWN without creating a second PO
    const sent = await t.mutation(api.purchaseOrders.recordStatus, {
      sessionToken: token,
      idempotencyKey: "st-sent",
      poId: ids.poId,
      status: "SENT",
      note: "Dikirim via WhatsApp",
    });
    expect(sent.status).toBe("SENT");
    const poCount = await t.run(async (ctx) => (await ctx.db.query("purchaseOrders").collect()).length);
    expect(poCount).toBe(1);

    // Wrong PO number rejected
    await expect(
      t.mutation(api.purchaseOrders.verifyCancellation, {
        sessionToken: token,
        idempotencyKey: "cancel-wrong",
        poId: ids.poId,
        expectedPoNumber: "PO-WRONG-99",
        evidenceId: ids.evidenceId,
        unitAlreadyShipped: false,
      }),
    ).rejects.toThrow("VALIDATION_ERROR");

    // Unit already shipped -> blocks cancellation & escalates case
    const shipped = await t.mutation(api.purchaseOrders.verifyCancellation, {
      sessionToken: token,
      idempotencyKey: "cancel-shipped",
      poId: ids.poId,
      expectedPoNumber: "PO-A-1",
      evidenceId: ids.evidenceId,
      unitAlreadyShipped: true,
    });
    expect(shipped.escalated).toBe(true);
    expect(shipped.status).toBe("SENT");
    const escalatedCase = await t.run((ctx) => ctx.db.get(ids.caseId));
    expect(escalatedCase?.state).toBe("ESCALATED");

    // Valid cancellation -> CANCELLED
    const cancelled = await t.mutation(api.purchaseOrders.verifyCancellation, {
      sessionToken: token,
      idempotencyKey: "cancel-ok",
      poId: ids.poId,
      expectedPoNumber: "PO-A-1",
      evidenceId: ids.evidenceId,
      unitAlreadyShipped: false,
    });
    expect(cancelled.escalated).toBe(false);
    expect(cancelled.status).toBe("CANCELLED");
  });
});
