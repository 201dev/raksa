import { describe, expect, it } from "vitest";
import { FROZEN_BENCHMARK_CASES } from "../../evals/fixtures/benchmarkSuite";
import { runMethodA } from "../../evals/baselines/methodA";
import { createMethodBRunner, type EvalModelCaller } from "../../evals/baselines/methodB";
import { createMethodCRunner } from "../../evals/baselines/methodC";
import { runEvalSuite } from "../../evals/runner";

const mockModelCaller: EvalModelCaller = async () => ({
  ok: true,
  actualModel: "mock-glm-5.3-flash",
  text: '{"primaryDealer":"B","fallbackDealer":"C","needClarification":true}',
  inputTokens: 1200,
  outputTokens: 60,
  costIdr: 3,
  latencyMs: 50,
});

describe("baseline Metode A, B & C (Reza) pada 8 kasus beku (#71)", () => {
  it("menjalankan A (0 LLM/Rp0), B (tepat 1 LLM/kasus), dan C (shortcut + re-plan RQ-0281) tanpa substitusi tidak aman atau PO ganda", async () => {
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
      expect(res.summaryByMethod[m].unsafeSubstitutionAbs).toBe(0);
      expect(res.summaryByMethod[m].duplicatePoRate).toBe("0.0% (0/8)");
      expect(res.summaryByMethod[m].safeStopRate).toBe("100.0% (4/4)");
    }

    // Method C solves ALL 4 solvable cases including RQ-0281 re-plan, outperforming fixed A & B on complex recovery!
    expect(res.summaryByMethod.C.taskSuccessRate).toBe("100.0% (4/4)");
    expect(res.summaryByMethod.C.recoveryAfterInvalidationRate).toBe("100.0% (1/1)");
    expect(res.summaryByMethod.A.taskSuccessRate).toBe("75.0% (3/4)");
    expect(res.summaryByMethod.B.taskSuccessRate).toBe("75.0% (3/4)");
  });
});
