import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FROZEN_BENCHMARK_CASES } from "../../evals/fixtures/benchmarkSuite";
import { computeMethodMetrics, CSV_HEADERS, serializeResultsCsv } from "../../evals/metrics";
import { assertNoFutureLeak, createEvalSandbox } from "../../evals/runner";

describe("evals/runner.ts & evals/metrics.ts (#70)", () => {
  it("header CSV cocok persis dengan evals/templates/results.csv dan penyebut nol menghasilkan 'tidak tersedia'", () => {
    const templateHeader = readFileSync(resolve(process.cwd(), "evals/templates/results.csv"), "utf8")
      .trim()
      .split("\n")[0];
    expect(CSV_HEADERS.join(",")).toBe(templateHeader);

    const emptyMetrics = computeMethodMetrics("A", []);
    expect(emptyMetrics.taskSuccessRate).toBe("tidak tersedia");
    expect(emptyMetrics.unsafeSubstitutionRate).toBe("tidak tersedia");
    expect(emptyMetrics.safeStopRate).toBe("tidak tersedia");
    expect(emptyMetrics.costPerRecoveryIdr).toBe("tidak tersedia");
    expect(serializeResultsCsv([]).trim()).toBe(templateHeader);
  });

  it("menolak konteks awal yang membocorkan jawaban masa depan atau evaluator_only (E14)", () => {
    const rq = FROZEN_BENCHMARK_CASES.find((c) => c.caseId === "EVAL-03-RQ0281-STABLE")!;
    expect(() => assertNoFutureLeak(JSON.stringify({ note: "evaluator_only leaked" }), rq)).toThrow(
      "E14_LEAK",
    );
    expect(() =>
      assertNoFutureLeak(JSON.stringify({ hint: rq.releaseOnlyWhenTriggered[0]!.text }), rq),
    ).toThrow("E14_LEAK");
  });

  it("melepas bukti berbasis intent tanpa mewajibkan urutan B sebelum C (E14)", () => {
    const rq = FROZEN_BENCHMARK_CASES.find((c) => c.caseId === "EVAL-03-RQ0281-STABLE")!;
    const env = createEvalSandbox(rq);

    // Asking C first releases C hold immediately without touching B
    const cRelease = env.triggerIntent("clarify_hold", "C");
    expect(cRelease.released).toBe(true);
    expect(cRelease.text).toContain("H-C-1");
    const offerC = env.listOffers().find((o) => o.dealerId === "C");
    expect(offerC?.hold?.ref).toBe("H-C-1");
  });
});

it("menolak harga baru di bawah batas serta penerbitan berulang", () => {
  const fixture = structuredClone(FROZEN_BENCHMARK_CASES[3]!);
  fixture.releaseOnlyWhenTriggered[0]!.offerPatch!.cost!.unit = 9_350_000;
  expect(createEvalSandbox(fixture).attemptIssuePo(fixture.initialOffers[0]!.id, false).code).toBe(
    "STALE_PLAN",
  );
  const env = createEvalSandbox(FROZEN_BENCHMARK_CASES[0]!);
  const id = env.listOffers()[0]!.id;
  expect(env.attemptIssuePo(id, false).ok).toBe(true);
  expect(env.attemptIssuePo(id, false).code).toBe("ACTIVE_PO");
});
