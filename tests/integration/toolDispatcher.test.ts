// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it } from "vitest";
import schema from "../../convex/schema";
import { internal } from "../../convex/_generated/api";
import {
  FORBIDDEN_MODEL_TOOLS,
  REZA_TOOL_DECLARATIONS,
} from "../../convex/agent/toolDeclarations";
import { clearTestClock, setTestClock } from "../../convex/lib/clock";

const modules = import.meta.glob("../../convex/**/*.ts");

afterEach(() => {
  clearTestClock();
});

describe("8 deklarasi alat Reza & server tool dispatcher (#34)", () => {
  it("hanya mendeklarasikan tepat 8 alat dan tidak pernah menyertakan request_confirmation atau issue_po", () => {
    const names = REZA_TOOL_DECLARATIONS.map((t) => t.function.name);
    expect(names).toHaveLength(8);
    for (const forbidden of FORBIDDEN_MODEL_TOOLS) {
      expect(names).not.toContain(forbidden);
    }
  });

  it("memblokir issue_po/request_confirmation dengan DISALLOWED_TOOL + audit, menolak argumen ekstra, dan membedakan EMPTY vs ERROR + isolasi toko", async () => {
    const t = convexTest(schema, modules);
    const NOW = 1_767_000_000_000;
    const DEADLINE = NOW + 48 * 3_600_000;
    setTestClock(NOW);

    const fixture = await t.run(async (ctx) => {
      const storeA = await ctx.db.insert("stores", {
        name: "Toko A",
        slug: "toko-a",
        timezone: "Asia/Jakarta",
        createdAt: NOW,
      });
      const storeB = await ctx.db.insert("stores", {
        name: "Toko B",
        slug: "toko-b",
        timezone: "Asia/Jakarta",
        createdAt: NOW,
      });
      const dealerA = await ctx.db.insert("dealers", {
        storeId: storeA,
        code: "DLR-A",
        name: "Dealer A",
        createdAt: NOW,
      });
      const dealerB = await ctx.db.insert("dealers", {
        storeId: storeB,
        code: "DLR-B",
        name: "Dealer B",
        createdAt: NOW,
      });
      const orderA = await ctx.db.insert("orders", {
        storeId: storeA,
        displayNumber: "RQ-0281",
        customerLabel: "Pembeli A",
        rowVersion: 1,
        deadlineExclusive: DEADLINE,
        createdAt: NOW,
        updatedAt: NOW,
      });
      const revA = await ctx.db.insert("orderRevisions", {
        storeId: storeA,
        orderId: orderA,
        version: 1,
        price: 10_000_000,
        currency: "IDR",
        minimumBps: 600,
        deadlineExclusive: DEADLINE,
        requirements: {
          productName: "Laptop 14",
          minRamGb: 16,
          officeLicense: "OHS permanen",
          warrantyType: "resmi",
          color: "abu-abu",
        },
        negotiableWithConsent: ["color"],
        createdAt: NOW,
      });
      await ctx.db.patch(orderA, { activeRevisionId: revA });

      const caseA = await ctx.db.insert("recoveryCases", {
        storeId: storeA,
        orderId: orderA,
        baseRevisionId: revA,
        goal: "Cari pengganti Dealer A",
        state: "INVESTIGATING",
        stepsUsed: 0,
        stepBudget: 12,
        createdAt: NOW,
        updatedAt: NOW,
      });

      const offerA = await ctx.db.insert("offers", {
        storeId: storeA,
        dealerId: dealerA,
        sku: "TB14-OHS",
        productName: "ThinkBook 14",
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

      const offerB = await ctx.db.insert("offers", {
        storeId: storeB,
        dealerId: dealerB,
        sku: "TB14-SECRET-B",
        productName: "ThinkBook 14 Toko B",
        condition: "NEW",
        quantity: 1,
        availabilityStatus: "CONFIRMED",
        costUnit: 8_000_000,
        costShipping: 0,
        costLicense: 0,
        costOther: 0,
        readyAt: DEADLINE - 3_600_000,
        priceExpiresAt: NOW + 12 * 3_600_000,
        claimIds: [],
        version: 1,
        updatedAt: NOW,
      });

      return { storeA, storeB, dealerA, orderA, caseA, offerA, offerB };
    });

    // 1. Block forbidden tools & record audit event
    for (const forbidden of ["issue_po", "request_confirmation", "drop_database"]) {
      const blocked = await t.mutation(internal.agent.dispatcher.dispatchTool, {
        storeId: fixture.storeA,
        caseId: fixture.caseA,
        orderId: fixture.orderA,
        baseRevision: 1,
        toolName: forbidden,
        rawArgsJson: "{}",
      });
      expect(blocked.status).toBe("ERROR");
      expect(blocked.errorCode).toBe("DISALLOWED_TOOL");
    }

    const audits = await t.run((ctx) =>
      ctx.db
        .query("auditEvents")
        .withIndex("by_store_case_sequence", (q) =>
          q.eq("storeId", fixture.storeA).eq("caseId", fixture.caseA),
        )
        .collect(),
    );
    expect(audits.filter((a) => a.type === "DISALLOWED_TOOL_ATTEMPT")).toHaveLength(3);

    // 2. Reject extra args (e.g. model trying to inject storeId)
    const extraArg = await t.mutation(internal.agent.dispatcher.dispatchTool, {
      storeId: fixture.storeA,
      caseId: fixture.caseA,
      orderId: fixture.orderA,
      baseRevision: 1,
      toolName: "search_pricelist",
      rawArgsJson: JSON.stringify({ query: "ThinkBook", storeId: fixture.storeB }),
    });
    expect(extraArg.status).toBe("ERROR");
    expect(extraArg.errorCode).toBe("INVALID_ARGS");

    // 3. EMPTY vs OK + cross-store isolation
    const emptySearch = await t.mutation(internal.agent.dispatcher.dispatchTool, {
      storeId: fixture.storeA,
      caseId: fixture.caseA,
      orderId: fixture.orderA,
      baseRevision: 1,
      toolName: "search_pricelist",
      rawArgsJson: JSON.stringify({ query: "TB14-SECRET-B" }),
    });
    expect(emptySearch.status).toBe("EMPTY");

    const okSearch = await t.mutation(internal.agent.dispatcher.dispatchTool, {
      storeId: fixture.storeA,
      caseId: fixture.caseA,
      orderId: fixture.orderA,
      baseRevision: 1,
      toolName: "search_pricelist",
      rawArgsJson: JSON.stringify({ query: "ThinkBook" }),
    });
    expect(okSearch.status).toBe("OK");
    expect(okSearch.evidenceRefs).toEqual([fixture.offerA]);

    // 4. evaluate_offer + draft_clarification
    const evalRes = await t.mutation(internal.agent.dispatcher.dispatchTool, {
      storeId: fixture.storeA,
      caseId: fixture.caseA,
      orderId: fixture.orderA,
      baseRevision: 1,
      toolName: "evaluate_offer",
      rawArgsJson: JSON.stringify({
        offerId: fixture.offerA,
        offerVersion: 1,
        baseRevision: 1,
      }),
    });
    expect(evalRes.status).toBe("OK");

    const draftRes = await t.mutation(internal.agent.dispatcher.dispatchTool, {
      storeId: fixture.storeA,
      caseId: fixture.caseA,
      orderId: fixture.orderA,
      baseRevision: 1,
      toolName: "draft_clarification",
      rawArgsJson: JSON.stringify({
        recipientId: fixture.dealerA,
        missingFields: ["hold_ref"],
        evidenceIds: [fixture.offerA],
        text: "Mohon konfirmasi hold untuk RQ-0281.",
      }),
    });
    expect(draftRes.status).toBe("OK");
  });
});
