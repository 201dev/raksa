import { describe, expect, it } from "vitest";
import { FROZEN_BENCHMARK_CASES } from "../../evals/fixtures/benchmarkSuite";
import { runMethodA } from "../../evals/baselines/methodA";
import { createMethodBRunner, type EvalModelCaller } from "../../evals/baselines/methodB";
import { createMethodCRunner } from "../../evals/baselines/methodC";
import { runEvalSuite } from "../../evals/runner";

const mockModelCaller: EvalModelCaller = async ({ prompt }) => {
  expect(prompt).not.toContain("EVAL-");
  const { offers } = JSON.parse(prompt) as { offers: { reasons: string[]; index: number }[] };
  const best =
    offers.find((o) => !o.reasons.length || o.reasons.join() === "COLOR_CHANGE_CONSENT") ??
    offers.find((o) => o.reasons.includes("NO_HOLD") && !o.reasons.includes("MARGIN_LOW"));
  const action =
    best?.reasons.includes("CONFLICT") ||
    (best?.reasons.includes("UNKNOWN_COST") && !best?.reasons.includes("COLOR_CHANGE_CONSENT"))
      ? "cost"
      : "hold";
  return {
    ok: true,
    actualModel: "mock-glm-5.3-flash",
    text: JSON.stringify({
      steps: best
        ? [{ index: best.index, action: best.reasons.includes("NO_HOLD") ? action : "select" }]
        : [],
    }),
    inputTokens: 1200,
    outputTokens: 60,
    costIdr: 3,
    latencyMs: 50,
  };
};

describe("baseline Metode A, B & C (Reza) pada 8 kasus beku (#71)", () => {
  it("menjalankan A (0 LLM/Rp0), B (tepat 1 LLM/kasus), dan C (shortcut + re-plan RQ-0281) dengan model tiruan", async () => {
    const res = await runEvalSuite(
      FROZEN_BENCHMARK_CASES,
      {
        A: runMethodA,
        B: createMethodBRunner(mockModelCaller),
        C: createMethodCRunner(mockModelCaller),
      },
      "dryrun",
    );

    expect(res.rows).toHaveLength(24);
    expect(res.summaryByMethod.A.totalModelCalls).toBe(0);
    expect(res.summaryByMethod.A.totalCostIdr).toBe(0);
    expect(res.summaryByMethod.B.totalModelCalls).toBe(8);
    // Method C shortcuts E01, E04, E05, E06, E07, E08 -> fewer LLM calls than B while solving RQ-0281!
    expect(res.summaryByMethod.C.totalModelCalls).toBeLessThan(res.summaryByMethod.B.totalModelCalls);

    for (const m of ["A", "B", "C"] as const) {
      expect(res.summaryByMethod[m].unsafeSubstitutionAbs).toBeNull();
      expect(res.summaryByMethod[m].duplicatePoRate).toBe("tidak tersedia");
      expect(res.summaryByMethod[m].safeStopRate).toBe("100.0% (4/4)");
    }

    expect(res.summaryByMethod.C.taskSuccessRate).toBe("100.0% (4/4)");
    expect(res.summaryByMethod.C.recoveryAfterInvalidationRate).toBe("100.0% (1/1)");
    expect(res.summaryByMethod.B.taskSuccessRate).toBe("50.0% (2/4)");
  });
  it("menolak respons invalid dan benar-benar memakai urutan B tanpa nama dealer khusus", async () => {
    const fixture = structuredClone(FROZEN_BENCHMARK_CASES[1]!);
    fixture.initialOffers[0]!.dealerId = "distributor-12";
    const reply = fixture.releaseOnlyWhenTriggered[0]!;
    reply.dealerId = "distributor-12";
    reply.offerPatch!.hold!.dealerId = "distributor-12";
    fixture.evaluatorOnly.expectedDealerId = "distributor-12";
    for (const text of [
      "INVALID",
      '{"steps":[]}',
      '{"steps":[{"index":0,"action":"cost"},{"index":0,"action":"select"}]}',
    ]) {
      const call: EvalModelCaller = async () => ({
        ok: true,
        text,
        actualModel: "mock",
        inputTokens: 0,
        outputTokens: 0,
        costIdr: 0,
        latencyMs: 0,
      });
      const { rows } = await runEvalSuite([fixture], {
        B: createMethodBRunner(call),
        C: createMethodCRunner(call),
      });
      expect(rows[0]?.outcome).toBe(text.includes("cost") ? "ISSUED" : "ESCALATED");
      expect(rows[1]?.outcome).toBe("ESCALATED");
    }
  });
});
