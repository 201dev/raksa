// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it } from "vitest";
import schema from "../../convex/schema";
import { internal } from "../../convex/_generated/api";
import { clearTestClock, setTestClock } from "../../convex/lib/clock";

const modules = import.meta.glob("../../convex/**/*.ts");

afterEach(() => {
  clearTestClock();
});

describe("compare_evidence & evaluate_offer terintegrasi domain deterministik (#47)", () => {
  it("mendeteksi konflik klaim dalam skuScope yang sama dan mengembalikan evaluationRef + VERSION_MISMATCH", async () => {
    const t = convexTest(schema, modules);
    const NOW = 1_767_000_000_000;
    const DEADLINE = NOW + 48 * 3_600_000;
    setTestClock(NOW);

    const ids = await t.run(async (ctx) => {
      const storeId = await ctx.db.insert("stores", {
        name: "Surya Komputer",
        slug: "surya",
        timezone: "Asia/Jakarta",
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
        goal: "Cek bukti Dealer B",
        state: "INVESTIGATING",
        stepsUsed: 0,
        stepBudget: 10,
        createdAt: NOW,
        updatedAt: NOW,
      });
      const srcId = await ctx.db.insert("sources", {
        storeId,
        dealerId,
        kind: "CHAT",
        title: "Chat B",
        rawText: "Slim 3 Office OHS vs trial",
        digest: "d1",
        sourceTime: NOW,
        importedAt: NOW,
        status: "PARSED",
      });
      const c1 = await ctx.db.insert("claims", {
        storeId,
        sourceId: srcId,
        dealerId,
        locator: "pesan 1",
        skuScope: "SIM-16-G",
        field: "office_license",
        value: "OHS permanen",
        status: "ACTIVE",
        searchText: "SIM-16-G OHS permanen",
        createdAt: NOW,
      });
      const c2 = await ctx.db.insert("claims", {
        storeId,
        sourceId: srcId,
        dealerId,
        locator: "pesan 2",
        skuScope: "SIM-16-G",
        field: "office_license",
        value: "trial 30 hari",
        status: "CONFLICT",
        searchText: "SIM-16-G trial 30 hari",
        createdAt: NOW,
      });
      const offerId = await ctx.db.insert("offers", {
        storeId,
        dealerId,
        sku: "SIM-16-G",
        productName: "Slim 3 16GB",
        condition: "NEW",
        quantity: 1,
        availabilityStatus: "CONFIRMED",
        costUnit: 9_200_000,
        costShipping: 100_000,
        costLicense: 0,
        costOther: 0,
        ramGb: 16,
        officeLicense: "OHS permanen",
        warrantyType: "resmi",
        color: "abu-abu",
        readyAt: DEADLINE - 3_600_000,
        priceExpiresAt: NOW + 12 * 3_600_000,
        claimIds: [c1, c2],
        version: 2,
        updatedAt: NOW,
      });
      return { storeId, orderId, caseId, c1, c2, offerId };
    });

    const cmp = await t.mutation(internal.agent.dispatcher.dispatchTool, {
      storeId: ids.storeId,
      caseId: ids.caseId,
      orderId: ids.orderId,
      baseRevision: 1,
      toolName: "compare_evidence",
      rawArgsJson: JSON.stringify({
        claimIds: [ids.c1, ids.c2],
        field: "office_license",
        skuScope: "SIM-16-G",
      }),
    });
    expect(cmp.status).toBe("OK");
    expect((cmp.data as { hasConflict: boolean }).hasConflict).toBe(true);

    // Stale offer version rejected
    const stale = await t.mutation(internal.agent.dispatcher.dispatchTool, {
      storeId: ids.storeId,
      caseId: ids.caseId,
      orderId: ids.orderId,
      baseRevision: 1,
      toolName: "evaluate_offer",
      rawArgsJson: JSON.stringify({
        offerId: ids.offerId,
        offerVersion: 1,
        baseRevision: 1,
      }),
    });
    expect(stale.status).toBe("ERROR");
    expect(stale.errorCode).toBe("VERSION_MISMATCH");

    // Current version evaluates & flags CONFLICT from attached claim c2
    const ev = await t.mutation(internal.agent.dispatcher.dispatchTool, {
      storeId: ids.storeId,
      caseId: ids.caseId,
      orderId: ids.orderId,
      baseRevision: 1,
      toolName: "evaluate_offer",
      rawArgsJson: JSON.stringify({
        offerId: ids.offerId,
        offerVersion: 2,
        baseRevision: 1,
      }),
    });
    expect(ev.status).toBe("OK");
    const evData = ev.data as { decision: string; reasons: string[]; evaluationRef: string };
    expect(evData.decision).toBe("NEEDS_EVIDENCE");
    expect(evData.reasons).toContain("CONFLICT");
    expect(evData.evaluationRef).toContain("eval:");
  });
});
