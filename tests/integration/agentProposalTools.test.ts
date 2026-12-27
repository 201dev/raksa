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

describe("draft_clarification & propose_recovery dengan validasi provenance (#48)", () => {
  it("menolak draft_clarification untuk kandidat REJECTED (E04) & menolak propose_recovery untuk kandidat NEEDS_EVIDENCE, namun menerima ELIGIBLE", async () => {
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
        code: "DLR-C",
        name: "Dealer C",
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
        state: "INVESTIGATING",
        stepsUsed: 0,
        stepBudget: 10,
        createdAt: NOW,
        updatedAt: NOW,
      });

      const rejectedOffer = await ctx.db.insert("offers", {
        storeId,
        dealerId,
        sku: "EXPENSIVE-SKU",
        productName: "Slim 3 Mahal",
        condition: "NEW",
        quantity: 1,
        availabilityStatus: "CONFIRMED",
        costUnit: 9_800_000,
        costShipping: 0,
        costLicense: 0,
        costOther: 0,
        ramGb: 16,
        officeLicense: "OHS permanen",
        warrantyType: "resmi",
        color: "abu-abu",
        readyAt: DEADLINE - 3_600_000,
        priceExpiresAt: NOW + 12 * 3_600_000,
        claimIds: [],
        version: 1,
        updatedAt: NOW,
      });

      const needsEvOffer = await ctx.db.insert("offers", {
        storeId,
        dealerId,
        sku: "NO-HOLD-SKU",
        productName: "Slim 3 Tanpa Hold",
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
        claimIds: [],
        version: 1,
        updatedAt: NOW,
      });

      const proofSource = await ctx.db.insert("sources", {
        storeId,
        dealerId: dealerId,
        kind: "CHAT",
        title: "Simulasi",
        digest: "test-hold",
        sourceTime: NOW,
        importedAt: NOW,
        status: "PARSED",
      });
      const proofId = await ctx.db.insert("claims", {
        storeId,
        sourceId: proofSource,
        dealerId: dealerId,
        locator: "1",
        skuScope: "ELIGIBLE-SKU",
        field: "dealer_reply",
        value: "Penawaran sintetis",
        status: "ACTIVE",
        searchText: "simulasi",
        createdAt: NOW,
      });
      const eligibleOffer = await ctx.db.insert("offers", {
        storeId,
        dealerId,
        sku: "ELIGIBLE-SKU",
        productName: "Slim 3 Siap",
        condition: "NEW",
        quantity: 1,
        availabilityStatus: "HELD",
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
        claimIds: [proofId],
        version: 1,
        updatedAt: NOW,
      });

      await ctx.db.insert("holds", {
        sourceClaimId: proofId,
        storeId,
        dealerId,
        offerId: eligibleOffer,
        orderId,
        sku: "ELIGIBLE-SKU",
        ref: "HLD-OK",
        quantity: 1,
        expiresAt: NOW + 6 * 3_600_000,
        status: "ACTIVE",
        createdAt: NOW,
      });

      return { storeId, dealerId, orderId, caseId, rejectedOffer, needsEvOffer, eligibleOffer };
    });

    // 1. draft_clarification on REJECTED offer blocked (E04)
    const blockedDraft = await t.mutation(internal.agent.dispatcher.dispatchTool, {
      storeId: ids.storeId,
      caseId: ids.caseId,
      orderId: ids.orderId,
      baseRevision: 1,
      toolName: "draft_clarification",
      rawArgsJson: JSON.stringify({
        recipientId: ids.dealerId,
        missingFields: ["color"],
        evidenceIds: [ids.rejectedOffer],
        text: "Warna apa saja kak?",
      }),
    });
    expect(blockedDraft.status).toBe("ERROR");
    expect(blockedDraft.errorCode).toBe("INVALID_ARGS");

    // 2. propose_recovery on NEEDS_EVIDENCE offer blocked
    const blockedPropose = await t.mutation(internal.agent.dispatcher.dispatchTool, {
      storeId: ids.storeId,
      caseId: ids.caseId,
      orderId: ids.orderId,
      baseRevision: 1,
      toolName: "propose_recovery",
      rawArgsJson: JSON.stringify({
        candidateId: ids.needsEvOffer,
        evidenceIds: [ids.needsEvOffer],
        diff: [],
      }),
    });
    expect(blockedPropose.status).toBe("ERROR");
    expect(blockedPropose.errorCode).toBe("INVALID_ARGS");

    // 3. propose_recovery on ELIGIBLE offer succeeds as internal PROPOSED plan (no PO issued)
    const okPropose = await t.mutation(internal.agent.dispatcher.dispatchTool, {
      storeId: ids.storeId,
      caseId: ids.caseId,
      orderId: ids.orderId,
      baseRevision: 1,
      toolName: "propose_recovery",
      rawArgsJson: JSON.stringify({
        candidateId: ids.eligibleOffer,
        evidenceIds: [ids.eligibleOffer],
        diff: [],
      }),
    });
    expect(okPropose.status).toBe("OK");
    expect((okPropose.data as { status: string }).status).toBe("PROPOSED");
  });
});
