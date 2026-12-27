"use node";

import { internalAction } from "../_generated/server";
import { internal } from "../_generated/api";
import { FROZEN_BENCHMARK_CASES } from "../../evals/fixtures/benchmarkSuite";
import { runEvalSuite } from "../../evals/runner";
import { runMethodA } from "../../evals/baselines/methodA";
import { createMethodBRunner, type EvalModelCaller } from "../../evals/baselines/methodB";
import { createMethodCRunner } from "../../evals/baselines/methodC";
import { callAriloChatCompletion } from "./ariloClient";
import { validateAriloConfig } from "./pricing";
import { REZA_SYSTEM_INSTRUCTIONS } from "./instructions";

declare const process: { env: Record<string, string | undefined> };

export const runLiveAbcBenchmark = internalAction({
  args: {},
  handler: async (ctx): Promise<Record<string, unknown>> => {
    const validated = validateAriloConfig({
      ARILO_API_KEY: process.env.ARILO_API_KEY,
      ARILO_MODEL: process.env.ARILO_MODEL,
      ARILO_BASE_URL: process.env.ARILO_BASE_URL,
    });
    if (!validated.ok) {
      return { ok: false, errorCode: validated.errorCode, message: validated.message };
    }

    const liveModelCaller: EvalModelCaller = async ({ caseId, stepTag, prompt }) => {
      const holderId = `bench:${caseId}:${stepTag}:${Date.now()}`;
      const lock = await ctx.runMutation(internal.agent.runs.acquireAriloLock, {
        holderId,
        ttlMs: 45_000,
      });
      if (!lock.acquired) {
        return {
          ok: false,
          actualModel: validated.config.model,
          inputTokens: 0,
          outputTokens: 0,
          costIdr: 0,
          latencyMs: 0,
        };
      }

      try {
        const res = await callAriloChatCompletion({
          config: validated.config,
          messages: [
            { role: "system", content: REZA_SYSTEM_INSTRUCTIONS },
            { role: "user", content: prompt },
          ],
          timeoutMs: 30_000,
          maxRetries: 2,
        });

        if (!res.ok) {
          return {
            ok: false,
            actualModel: res.actualModel,
            inputTokens: 0,
            outputTokens: 0,
            costIdr: 0,
            latencyMs: res.latencyMs,
          };
        }

        return {
          ok: true,
          actualModel: res.actualModel,
          text: res.text,
          inputTokens: res.inputTokens ?? 0,
          outputTokens: res.outputTokens ?? 0,
          costIdr: res.estimatedCostIdr ?? 0,
          latencyMs: res.latencyMs,
        };
      } finally {
        await ctx.runMutation(internal.agent.runs.releaseAriloLock, { holderId });
      }
    };

    const suiteResult = await runEvalSuite(
      FROZEN_BENCHMARK_CASES,
      {
        A: runMethodA,
        B: createMethodBRunner(liveModelCaller),
        C: createMethodCRunner(liveModelCaller),
      },
      "live-20261227",
    );

    const byStore: Record<string, { cases: number; modelCalls: number; costIdr: number; totalSystemS: number }> = {};
    for (const r of suiteResult.rows) {
      const entry = (byStore[r.store_ref] ??= { cases: 0, modelCalls: 0, costIdr: 0, totalSystemS: 0 });
      entry.cases += 1;
      entry.modelCalls += r.model_calls;
      entry.costIdr += r.cost_idr;
      entry.totalSystemS = Number((entry.totalSystemS + r.system_s).toFixed(3));
    }

    return {
      ok: true,
      model: validated.config.model,
      totalRows: suiteResult.rows.length,
      summaryByMethod: suiteResult.summaryByMethod,
      summaryByStore: byStore,
      csv: suiteResult.csv,
    };
  },
});
