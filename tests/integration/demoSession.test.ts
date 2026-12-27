// @vitest-environment edge-runtime
import { setTestClock, clearTestClock } from "../../convex/lib/clock";
import workflow from "@convex-dev/workflow/test";
import { convexTest } from "convex-test";
import { expect, it, vi } from "vitest";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
const modules = import.meta.glob("../../convex/**/*.ts");

it("mengisolasi dua sesi sintetis, menolak kunci silang dan mencabut sesi", async () => {
  const t = convexTest(schema, modules);
  const a = "a".repeat(40),
    b = "b".repeat(40);
  vi.stubEnv("RAKSA_DEMO_ALPHA_KEY", a);
  vi.stubEnv("RAKSA_DEMO_BETA_KEY", b);
  try {
    await expect(t.action(api.stores.loginDemo, { alias: "beta", accessKey: a })).rejects.toThrow(
      "FORBIDDEN",
    );
    const alpha = await t.action(api.stores.loginDemo, { alias: "alpha", accessKey: a });
    const beta = await t.action(api.stores.loginDemo, { alias: "beta", accessKey: b });
    const left = { sessionToken: alpha.sessionToken },
      right = { sessionToken: beta.sessionToken };
    const order = await t.mutation(api.devSeed.seedRQ0281, { ...left, idempotencyKey: "demo" });
    await expect(t.query(api.orders.get, { ...right, orderId: order.orderId })).rejects.toThrow("NOT_FOUND");
    await t.mutation(api.stores.logout, left);
    await expect(t.query(api.stores.getPolicy, left)).rejects.toThrow("FORBIDDEN");
    expect((await t.query(api.stores.getPolicy, right)).defaultMinimumBps).toBe(1000);
  } finally {
    vi.unstubAllEnvs();
  }
});

it.each(["approve", "decline", "reprice"])(
  "melanjutkan gerbang dealer dan pembeli dengan keputusan %s",
  async (scenario) => {
    const accepted = scenario !== "decline";
    vi.useFakeTimers();
    setTestClock(Date.now());
    const t = convexTest(schema, modules);
    workflow.register(t);
    const accessKey = "x".repeat(40);
    vi.stubEnv("RAKSA_DEMO_ALPHA_KEY", accessKey);
    vi.stubEnv("ARILO_API_KEY", "mock");
    vi.stubEnv("ARILO_MODEL", "glm-5.3-flash");
    try {
      const { sessionToken } = await t.action(api.stores.loginDemo, { alias: "alpha", accessKey });
      const { orderId } = await t.mutation(api.devSeed.seedRQ0281, { sessionToken, idempotencyKey: "seed" });
      const offer = await t.run((ctx) =>
        ctx.db
          .query("offers")
          .filter((q) => q.eq(q.field("color"), "biru"))
          .first(),
      );
      const candidateId = offer!._id;
      const actions = [
        {
          name: "draft_clarification",
          arguments: JSON.stringify({
            recipientId: offer!.dealerId,
            missingFields: ["hold"],
            evidenceIds: [candidateId],
            text: "Apakah tersedia reservasi?",
          }),
        },
        {
          name: "propose_recovery",
          arguments: JSON.stringify({ candidateId, evidenceIds: [candidateId], diff: [] }),
        },
      ];
      const fetch = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              model: "glm-5.3-flash",
              choices: [{ message: { tool_calls: [{ function: actions.shift() }] } }],
            }),
          ),
      );
      vi.stubGlobal("fetch", fetch);

      const { caseId } = await t.mutation(api.recoveries.startRecovery, {
        sessionToken,
        orderId,
        idempotencyKey: "begin",
        goal: "Selamatkan pesanan",
      });
      const advance = async () => {
        await t.finishAllScheduledFunctions(vi.runAllTimers);
        return t.query(api.recoveries.get, { caseId, sessionToken });
      };
      const dealer = await advance();
      const draft = dealer.requests[0]!;
      expect(draft.role).toBe("DEALER");
      await t.mutation(api.approvals.decide, {
        caseId,
        sessionToken,
        requestId: draft._id,
        action: "APPROVE_MESSAGE",
        outcome: "APPROVED",
        expectedVersion: draft.requestVersion,
        payloadDigest: draft.payloadDigest,
        idempotencyKey: "dealer-msg",
      });
      const dLink = await t.action(api.requests.activate, { sessionToken, requestId: draft._id });
      expect((await advance()).recovery.state).toBe("WAIT_REPLY");
      expect(fetch).toHaveBeenCalledTimes(1);
      const reply = {
        token: dLink.shareUrl.split("#")[1]!,
        requestVersion: draft.requestVersion,
        sku: offer!.sku,
        quantity: 1,
        holdRef: "hold-1",
        holdOrderNumber: "RQ-0281",
        holdUntil: Date.now() + 86400000,
        availability: "HELD",
      };
      await expect(t.action(api.requests.respondDealer, { ...reply, sku: "SKU-LAIN" })).rejects.toThrow(
        "STALE_PLAN",
      );
      await expect(t.action(api.requests.respondDealer, { ...reply, readyAt: 0 })).rejects.toThrow(
        "VALIDATION_ERROR",
      );
      await t.action(api.requests.respondDealer, reply);
      await expect(t.action(api.requests.respondDealer, { ...reply, costUnit: null })).rejects.toThrow(
        "IDEMPOTENCY_CONFLICT",
      );
      expect((await t.action(api.requests.respondDealer, reply)).duplicate).toBe(true);
      const first = await advance();
      expect(first.recovery.state, first.recovery.reason).toBe("WAIT_OWNER");
      const request = first.requests.find((r) => r.role === "BUYER")!;
      expect(request.role).toBe("BUYER");
      const requestId = request._id;
      await t.mutation(api.approvals.decide, {
        caseId,
        sessionToken,
        requestId,
        action: "APPROVE_MESSAGE",
        outcome: "APPROVED",
        expectedVersion: request.requestVersion,
        payloadDigest: request.payloadDigest,
        idempotencyKey: "msg",
      });
      expect((await advance()).recovery.state).toBe("LINK_READY");
      const link = await t.action(api.requests.activate, { sessionToken, requestId });
      const response = { token: link.shareUrl.split("#")[1]!, requestVersion: link.requestVersion, accepted };
      await t.action(api.requests.respondBuyer, response);
      expect((await t.action(api.requests.respondBuyer, response)).duplicate).toBe(true);
      const next = await advance();
      expect(next.allowedActions.canAuthorizePo).toBe(accepted);
      if (!accepted) {
        expect(next.recovery.state).toBe("ESCALATED");
        expect(await t.run((ctx) => ctx.db.query("purchaseOrders").collect())).toHaveLength(0);
        return;
      }
      const plan = next.plans[0]!;
      const approve = () =>
        t.mutation(api.approvals.decide, {
          caseId,
          sessionToken,
          planId: plan._id,
          action: "APPROVE_PO",
          outcome: "APPROVED",
          expectedVersion: plan.version,
          payloadDigest: plan.payloadDigest,
          idempotencyKey: "po",
        });
      if (scenario === "reprice") {
        await t.run(async (ctx) => {
          const current = (await ctx.db.get(candidateId))!;
          await ctx.db.patch(candidateId, {
            costUnit: current.costUnit! + 50000,
            version: current.version + 1,
          });
        });
        await expect(approve()).rejects.toThrow("STALE_PLAN");
        expect(await t.run((ctx) => ctx.db.query("purchaseOrders").collect())).toHaveLength(0);
        return;
      }
      await approve();
      expect((await advance()).recovery.state).toBe("ISSUED");
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(await t.run((ctx) => ctx.db.query("purchaseOrders").collect())).toHaveLength(1);
    } finally {
      clearTestClock();
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  },
  20000,
);
