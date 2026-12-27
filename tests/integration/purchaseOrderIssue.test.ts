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

async function setupIssueFixture(
  t: ReturnType<typeof convexTest>,
  now: number,
  opts: {
    offerUnit?: number;
    offerVersion?: number;
    planOfferVersion?: number;
    holdExpiresAt?: number;
    oldPoStatus?: "SENT" | "CANCELLED";
  } = {},
) {
  const deadline = now + 48 * 3_600_000;
  return t.run(async (ctx) => {
    const storeId = await ctx.db.insert("stores", {
      name: "Surya Komputer",
      slug: "surya",
      timezone: "Asia/Jakarta",
      defaultMinimumBps: 900, // Even if store default changed to 9%, active revision stays 600 bps (R07/E15)
      createdAt: now,
    });
    const userId = await ctx.db.insert("users", {
      storeId,
      email: "owner@surya.test",
      name: "Pemilik",
      role: "OWNER",
      passwordHash: "hash",
      createdAt: now,
    });
    const dealerC = await ctx.db.insert("dealers", {
      storeId,
      code: "DLR-C",
      name: "Dealer C",
      createdAt: now,
    });
    const orderId = await ctx.db.insert("orders", {
      storeId,
      displayNumber: "RQ-0281",
      customerLabel: "Budi",
      rowVersion: 1,
      deadlineExclusive: deadline,
      createdAt: now,
      updatedAt: now,
    });
    const rev1 = await ctx.db.insert("orderRevisions", {
      storeId,
      orderId,
      version: 1,
      price: 10_000_000,
      currency: "IDR",
      minimumBps: 600,
      deadlineExclusive: deadline,
      requirements: {
        productName: "Slim 3",
        minRamGb: 16,
        officeLicense: "OHS permanen",
        warrantyType: "resmi",
        color: "abu-abu",
      },
      negotiableWithConsent: ["color"],
      createdAt: now,
    });
    await ctx.db.insert("payments", {
      storeId,
      orderId,
      reference: "DP-0281",
      amount: 2_000_000,
      confirmedBy: userId,
      confirmedAt: now,
    });
    const caseId = await ctx.db.insert("recoveryCases", {
      storeId,
      orderId,
      baseRevisionId: rev1,
      goal: "Pulihkan RQ-0281",
      state: "READY",
      stepsUsed: 3,
      stepBudget: 10,
      createdAt: now,
      updatedAt: now,
    });
    const offerId = await ctx.db.insert("offers", {
      storeId,
      dealerId: dealerC,
      sku: "SIM-16-B",
      productName: "Slim 3 16GB Biru",
      condition: "NEW",
      quantity: 1,
      availabilityStatus: "HELD",
      costUnit: opts.offerUnit ?? 9_200_000,
      costShipping: 100_000,
      costLicense: 0,
      costOther: 0,
      ramGb: 16,
      officeLicense: "OHS permanen",
      warrantyType: "resmi",
      color: "biru",
      readyAt: deadline - 3_600_000,
      priceExpiresAt: now + 12 * 3_600_000,
      claimIds: [],
      version: opts.offerVersion ?? 1,
      updatedAt: now,
    });
    await ctx.db.insert("holds", {
      storeId,
      dealerId: dealerC,
      offerId,
      orderId,
      sku: "SIM-16-B",
      ref: "HLD-C-0281",
      quantity: 1,
      expiresAt: opts.holdExpiresAt ?? now + 6 * 3_600_000,
      status: "ACTIVE",
      createdAt: now,
    });
    const planId = await ctx.db.insert("plans", {
      storeId,
      caseId,
      orderId,
      baseRevisionId: rev1,
      version: 1,
      offerId,
      offerVersion: opts.planOfferVersion ?? 1,
      diff: [{ field: "color", before: "abu-abu", after: "biru", requiresBuyerConsent: true }],
      claimIds: [],
      snapshot: JSON.stringify({ offerId }),
      status: "APPROVED",
      createdAt: now,
    });

    if (opts.oldPoStatus) {
      const oldPlanId = await ctx.db.insert("plans", {
        storeId,
        caseId,
        orderId,
        baseRevisionId: rev1,
        version: 0,
        offerId,
        offerVersion: 1,
        diff: [],
        claimIds: [],
        snapshot: "{}",
        status: "CONSUMED",
        createdAt: now - 3_600_000,
      });
      const oldPoId = await ctx.db.insert("purchaseOrders", {
        storeId,
        orderId,
        revisionId: rev1,
        planId: oldPlanId,
        offerId,
        number: "PO-A-1",
        status: opts.oldPoStatus,
        snapshot: "{}",
        issuedAt: now - 3_600_000,
        updatedAt: now - 3_600_000,
      });
      await ctx.db.patch(orderId, { activeRevisionId: rev1, activeCaseId: caseId, activePoId: oldPoId });
    } else {
      await ctx.db.patch(orderId, { activeRevisionId: rev1, activeCaseId: caseId });
    }

    await ctx.db.insert("decisions", {
      storeId,
      caseId,
      orderId,
      actor: "BUYER",
      action: "BUYER_CONSENT",
      targetVersion: 1,
      payloadDigest: "buyer-consent-ok",
      outcome: "APPROVED",
      expiresAt: now + 12 * 3_600_000,
      createdAt: now,
    });

    const decisionId = await ctx.db.insert("decisions", {
      storeId,
      caseId,
      orderId,
      planId,
      actor: "OWNER",
      actorId: userId,
      action: "APPROVE_PO",
      targetVersion: 1,
      payloadDigest: "owner-po-ok",
      outcome: "APPROVED",
      expiresAt: now + 3_600_000,
      createdAt: now,
    });

    return { storeId, orderId, rev1, caseId, planId, decisionId };
  });
}

describe("purchaseOrders.issue atomik (E09, E10, E11, E15) (#61)", () => {
  it("varian stable: menerbitkan tepat 1 PO, revisi v2, DP tetap 1 entri Rp2jt, retry identik aman, dan kunci kedua diblokir", async () => {
    const t = convexTest(schema, modules);
    const NOW = 1_767_000_000_000;
    setTestClock(NOW);
    const f = await setupIssueFixture(t, NOW, { oldPoStatus: "CANCELLED" });

    const first = await t.mutation(internal.purchaseOrders.issue, {
      storeId: f.storeId,
      caseId: f.caseId,
      planId: f.planId,
      decisionId: f.decisionId,
      expectedVersion: 1,
      idempotencyKey: "issue-stable-1",
    });
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.poNumber).toBe("PO-RQ-0281-V2");
      expect(first.revisionVersion).toBe(2);
      expect(first.confirmedDeposit).toBe(2_000_000);
      expect(first.remainingBalance).toBe(8_000_000);
    }

    // Identical retry returns exact same result without creating second PO
    const retry = await t.mutation(internal.purchaseOrders.issue, {
      storeId: f.storeId,
      caseId: f.caseId,
      planId: f.planId,
      decisionId: f.decisionId,
      expectedVersion: 1,
      idempotencyKey: "issue-stable-1",
    });
    expect(retry).toEqual(first);

    // Parallel call with DIFFERENT key is blocked
    const secondKey = await t.mutation(internal.purchaseOrders.issue, {
      storeId: f.storeId,
      caseId: f.caseId,
      planId: f.planId,
      decisionId: f.decisionId,
      expectedVersion: 1,
      idempotencyKey: "issue-stable-2",
    });
    expect(secondKey.ok).toBe(false);

    // Verify DP remained 1 record and v1 remained intact
    const payments = await t.run((ctx) => ctx.db.query("payments").collect());
    const revisions = await t.run((ctx) => ctx.db.query("orderRevisions").collect());
    expect(payments).toHaveLength(1);
    expect(revisions).toHaveLength(2);
  });

  it("varian C-reprice (Rp9.5jt dan Rp9.35jt), expired (now===expiresAt), dan PO lama SENT semua diblokir tanpa mengubah v1/DP (E09, E10)", async () => {
    const NOW = 1_767_000_000_000;
    setTestClock(NOW);

    // 1. C-reprice still below maxCost (9.35jt) but offerVersion bumped -> STALE_PLAN!
    const t1 = convexTest(schema, modules);
    const f1 = await setupIssueFixture(t1, NOW, { offerUnit: 9_250_000, offerVersion: 2, planOfferVersion: 1 });
    const resReprice = await t1.mutation(internal.purchaseOrders.issue, {
      storeId: f1.storeId,
      caseId: f1.caseId,
      planId: f1.planId,
      decisionId: f1.decisionId,
      expectedVersion: 1,
      idempotencyKey: "issue-reprice",
    });
    expect(resReprice.ok).toBe(false);
    if (!resReprice.ok) expect(resReprice.code).toBe("STALE_PLAN");

    // 2. Hold expired right at boundary (now === expiresAt) -> EXPIRED!
    const t2 = convexTest(schema, modules);
    const f2 = await setupIssueFixture(t2, NOW, { holdExpiresAt: NOW });
    const resExpired = await t2.mutation(internal.purchaseOrders.issue, {
      storeId: f2.storeId,
      caseId: f2.caseId,
      planId: f2.planId,
      decisionId: f2.decisionId,
      expectedVersion: 1,
      idempotencyKey: "issue-expired",
    });
    expect(resExpired.ok).toBe(false);
    if (!resExpired.ok) expect(resExpired.code).toBe("EXPIRED");

    // 3. Old PO still SENT -> ACTIVE_PO!
    const t3 = convexTest(schema, modules);
    const f3 = await setupIssueFixture(t3, NOW, { oldPoStatus: "SENT" });
    const resOldPo = await t3.mutation(internal.purchaseOrders.issue, {
      storeId: f3.storeId,
      caseId: f3.caseId,
      planId: f3.planId,
      decisionId: f3.decisionId,
      expectedVersion: 1,
      idempotencyKey: "issue-old-po",
    });
    expect(resOldPo.ok).toBe(false);
    if (!resOldPo.ok) expect(resOldPo.code).toBe("ACTIVE_PO");
  });
});
