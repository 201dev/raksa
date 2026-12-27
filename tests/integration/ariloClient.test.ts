// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import schema from "../../convex/schema";
import { internal } from "../../convex/_generated/api";
import { assertTextOnlyMessages, estimateCostIdr, validateAriloConfig } from "../../convex/agent/pricing";
import { callAriloChatCompletion } from "../../convex/agent/ariloClient";
import { clearTestClock, setTestClock } from "../../convex/lib/clock";

const modules = import.meta.glob("../../convex/**/*.ts");

afterEach(() => {
  clearTestClock();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Arilo client config, retry, cost tracking & concurrency lock (#32)", () => {
  it("menolak API key kosong, model bukan GLM 5.3 Flash, dan masukan nonteks sebelum kirim", () => {
    expect(validateAriloConfig({ ARILO_API_KEY: "", ARILO_MODEL: "glm-5.3-flash" }).ok).toBe(false);
    expect(validateAriloConfig({ ARILO_API_KEY: "key", ARILO_MODEL: "gemini-3.8-flash" }).ok).toBe(false);
    expect(validateAriloConfig({ ARILO_API_KEY: "key", ARILO_MODEL: "glm-5.3-flash" }).ok).toBe(true);

    expect(() =>
      assertTextOnlyMessages([{ role: "user", content: [{ type: "image_url", url: "x" }] }]),
    ).toThrow("NON_TEXT_INPUT");
    expect(estimateCostIdr(undefined, 100)).toBeNull();
    expect(estimateCostIdr(1_000, 500)).toBeGreaterThan(0);
  });

  it("melakukan retry selektif maks 2x pada HTTP 5xx dan berhenti langsung pada 429 tanpa ganti model", async () => {
    const config = { apiKey: "test-key", model: "glm-5.3-flash", baseUrl: "https://api.arilo.id/v1" };
    const noSleep = async () => {};

    let calls5xx = 0;
    const fetch5xx = vi.fn(async () => {
      calls5xx += 1;
      if (calls5xx <= 2) {
        return new Response("upstream error", { status: 503 });
      }
      return new Response(
        JSON.stringify({
          model: "glm-5.3-flash",
          choices: [
            {
              message: {
                tool_calls: [
                  {
                    id: "tc_1",
                    function: {
                      name: "search_pricelist",
                      arguments: JSON.stringify({ query: "ThinkBook 14" }),
                    },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 400, completion_tokens: 60, total_tokens: 460 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const okRes = await callAriloChatCompletion({
      config,
      messages: [{ role: "user", content: "Cari ThinkBook 14" }],
      fetchImpl: fetch5xx,
      sleepImpl: noSleep,
    });
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.attempts).toHaveLength(3);
      expect(okRes.functionCall?.name).toBe("search_pricelist");
      expect(okRes.totalTokens).toBe(460);
    }

    const fetch429 = vi.fn(
      async () => new Response("rate limit", { status: 429 }),
    ) as unknown as typeof fetch;
    const failRes = await callAriloChatCompletion({
      config,
      messages: [{ role: "user", content: "Cari ThinkBook 14" }],
      fetchImpl: fetch429,
      sleepImpl: noSleep,
    });
    expect(failRes.ok).toBe(false);
    expect(failRes.attempts).toHaveLength(1);
    if (!failRes.ok) {
      expect(failRes.errorCode).toBe("MODEL_UNAVAILABLE");
    }
  });

  it("menahan akun setelah batas waktu tanpa retry sampai masa kunci habis", async () => {
    const t = convexTest(schema, modules);
    const now = 1767000000000;
    setTestClock(now);
    vi.stubEnv("ARILO_API_KEY", "mock");
    vi.stubEnv("ARILO_MODEL", "glm-5.3-flash");
    const fetch = vi.fn(async () => {
      throw Object.assign(new Error("timeout"), { name: "AbortError" });
    });
    vi.stubGlobal("fetch", fetch);
    const smoke = () => t.action(internal.agent.ariloClient.liveSmokeTest, {});
    expect(await smoke()).toMatchObject({ ok: false, errorCode: "MODEL_TIMEOUT" });
    expect(await smoke()).toMatchObject({ ok: false, errorCode: "MODEL_BUSY" });
    expect(fetch).toHaveBeenCalledTimes(1);
    setTestClock(now + 120001);
    expect(await smoke()).toMatchObject({ ok: false, errorCode: "MODEL_TIMEOUT" });
  });

  it("menegakkan maksimal 1 panggilan aktif per akun Arilo lintas kasus", async () => {
    const t = convexTest(schema, modules);
    const NOW = 1_767_000_000_000;
    setTestClock(NOW);

    const lock1 = await t.mutation(internal.agent.runs.acquireAriloLock, {
      holderId: "case-A:step-1",
      ttlMs: 30_000,
    });
    expect(lock1.acquired).toBe(true);

    const lock2 = await t.mutation(internal.agent.runs.acquireAriloLock, {
      holderId: "case-B:step-1",
      ttlMs: 30_000,
    });
    expect(lock2.acquired).toBe(false);
    expect(lock2.activeHolderId).toBe("case-A:step-1");

    await t.mutation(internal.agent.runs.releaseAriloLock, { holderId: "case-A:step-1" });

    const lock3 = await t.mutation(internal.agent.runs.acquireAriloLock, {
      holderId: "case-B:step-1",
      ttlMs: 30_000,
    });
    expect(lock3.acquired).toBe(true);
  });
});
