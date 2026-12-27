"use node";

import type { Id } from "../_generated/dataModel";
import { internalAction, type ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";

declare const process: { env: Record<string, string | undefined> };
import { v } from "convex/values";
import { PROMPT_VERSION, REZA_SYSTEM_INSTRUCTIONS } from "./instructions";
import {
  assertTextOnlyMessages,
  estimateCostIdr,
  validateAriloConfig,
  type AriloConfig,
  type AriloTextMessage,
} from "./pricing";
import { REZA_TOOL_DECLARATIONS, type AriloToolDeclaration } from "./toolDeclarations";
import type { AriloFunctionCall } from "./parseDecision";

export type AriloErrorCode =
  "MODEL_CONFIG_ERROR" | "NON_TEXT_INPUT" | "MODEL_BUSY" | "MODEL_TIMEOUT" | "MODEL_UNAVAILABLE";

export interface AriloAttemptMetrics {
  attempt: number;
  status: "OK" | "ERROR";
  httpStatus?: number;
  errorCode?: AriloErrorCode;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  estimatedCostIdr: number | null;
  actualModel: string;
}

export interface AriloCallSuccess {
  ok: true;
  actualModel: string;
  text?: string;
  functionCall?: AriloFunctionCall;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  estimatedCostIdr: number | null;
  latencyMs: number;
  attempts: AriloAttemptMetrics[];
}

export interface AriloCallFailure {
  ok: false;
  errorCode: AriloErrorCode;
  message: string;
  actualModel: string;
  latencyMs: number;
  attempts: AriloAttemptMetrics[];
}

export type AriloCallResult = AriloCallSuccess | AriloCallFailure;

interface OpenAIChatResponse {
  model?: string;
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: Array<{
        id?: string;
        function?: {
          name?: string;
          arguments?: string;
        };
      }>;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

export async function callAriloChatCompletion(params: {
  config: AriloConfig;
  messages: unknown[];
  tools?: readonly AriloToolDeclaration[];
  timeoutMs?: number;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
}): Promise<AriloCallResult> {
  const fetchFn = params.fetchImpl ?? fetch;
  const sleepFn = params.sleepImpl ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const timeoutMs = params.timeoutMs ?? 30_000;
  const maxRetries = Math.min(Math.max(params.maxRetries ?? 2, 0), 2);
  const attempts: AriloAttemptMetrics[] = [];
  const overallStart = Date.now();

  try {
    assertTextOnlyMessages(params.messages);
  } catch (err) {
    return {
      ok: false,
      errorCode: "NON_TEXT_INPUT",
      message: err instanceof Error ? err.message : "Masukan nonteks ditolak.",
      actualModel: params.config.model,
      latencyMs: Date.now() - overallStart,
      attempts,
    };
  }

  const textMessages: AriloTextMessage[] = params.messages;
  const url = `${params.config.baseUrl}/chat/completions`;
  const body = JSON.stringify({
    model: params.config.model,
    messages: textMessages,
    ...(params.tools && params.tools.length > 0 ? { tools: params.tools, tool_choice: "auto" } : {}),
    temperature: 0.1,
  });

  for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
    const attemptStart = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchFn(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${params.config.apiKey}`,
        },
        body,
        signal: controller.signal,
      });

      const latencyMs = Date.now() - attemptStart;

      if (!response.ok) {
        const isTransient = response.status >= 500 && response.status < 600;
        const errorCode: AriloErrorCode = "MODEL_UNAVAILABLE";
        attempts.push({
          attempt,
          status: "ERROR",
          httpStatus: response.status,
          errorCode,
          latencyMs,
          estimatedCostIdr: null,
          actualModel: params.config.model,
        });

        if (isTransient && attempt <= maxRetries) {
          await sleepFn(attempt * 500);
          continue;
        }

        return {
          ok: false,
          errorCode,
          message: `Layanan model Arilo mengembalikan HTTP ${response.status}.`,
          actualModel: params.config.model,
          latencyMs: Date.now() - overallStart,
          attempts,
        };
      }

      const data = (await response.json()) as OpenAIChatResponse;
      const actualModel = data.model?.trim();
      if (actualModel !== params.config.model) throw new Error("Model Arilo tidak sesuai konfigurasi.");
      const inputTokens = data.usage?.prompt_tokens;
      const outputTokens = data.usage?.completion_tokens;
      const totalTokens =
        data.usage?.total_tokens ??
        (inputTokens !== undefined && outputTokens !== undefined ? inputTokens + outputTokens : undefined);
      const estimatedCostIdr = estimateCostIdr(inputTokens, outputTokens);

      const message = data.choices?.[0]?.message;
      if ((message?.tool_calls?.length ?? 0) > 1) throw new Error("Satu alat per langkah.");
      const firstToolCall = message?.tool_calls?.[0];
      let functionCall: AriloFunctionCall | undefined;

      if (firstToolCall?.function?.name) {
        let parsedArgs: Record<string, unknown> = {};
        if (firstToolCall.function.arguments) {
          try {
            parsedArgs = JSON.parse(firstToolCall.function.arguments) as Record<string, unknown>;
          } catch {
            parsedArgs = {};
          }
        }
        functionCall = {
          name: firstToolCall.function.name,
          arguments: parsedArgs,
        };
      }

      attempts.push({
        attempt,
        status: "OK",
        httpStatus: response.status,
        latencyMs,
        inputTokens,
        outputTokens,
        totalTokens,
        estimatedCostIdr,
        actualModel,
      });

      return {
        ok: true,
        actualModel,
        text: message?.content ?? undefined,
        functionCall,
        inputTokens,
        outputTokens,
        totalTokens,
        estimatedCostIdr,
        latencyMs: Date.now() - overallStart,
        attempts,
      };
    } catch (err) {
      const latencyMs = Date.now() - attemptStart;
      const isTimeout = err instanceof Error && err.name === "AbortError";
      const errorCode: AriloErrorCode = isTimeout ? "MODEL_TIMEOUT" : "MODEL_UNAVAILABLE";

      attempts.push({
        attempt,
        status: "ERROR",
        errorCode,
        latencyMs,
        estimatedCostIdr: null,
        actualModel: params.config.model,
      });

      // A dropped connection does not prove that the upstream request stopped.

      return {
        ok: false,
        errorCode,
        message: isTimeout
          ? "Permintaan ke layanan model melewati batas waktu."
          : "Gagal menghubungi layanan model Arilo.",
        actualModel: params.config.model,
        latencyMs: Date.now() - overallStart,
        attempts,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    errorCode: "MODEL_UNAVAILABLE",
    message: "Layanan model tidak merespons setelah batas percobaan ulang.",
    actualModel: params.config.model,
    latencyMs: Date.now() - overallStart,
    attempts,
  };
}

export async function callWithAriloLock(
  ctx: ActionCtx,
  params: Parameters<typeof callAriloChatCompletion>[0],
  caseId?: Id<"recoveryCases">,
): Promise<AriloCallResult> {
  const holderId = crypto.randomUUID();
  const lock = await ctx.runMutation(internal.agent.runs.acquireAriloLock, {
    holderId,
    caseId,
    ttlMs: 120_000,
  });
  if (!lock.acquired)
    return {
      ok: false,
      errorCode: "MODEL_BUSY",
      message: "Akun Arilo sedang sibuk.",
      actualModel: params.config.model,
      latencyMs: 0,
      attempts: [],
    };
  const result = await callAriloChatCompletion(params);
  // Keep the lease until expiry when no HTTP response confirmed completion.
  if (result.ok || !result.attempts.length || result.attempts.at(-1)?.httpStatus !== undefined) {
    await ctx.runMutation(internal.agent.runs.releaseAriloLock, { holderId });
  }
  return result;
}

export const invokeRezaModel = internalAction({
  args: {
    storeId: v.id("stores"),
    caseId: v.id("recoveryCases"),
    correlationId: v.string(),
    userPrompt: v.string(),
    evidenceIds: v.array(v.string()),
    includeTools: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const validated = validateAriloConfig({
      ARILO_API_KEY: process.env.ARILO_API_KEY,
      ARILO_MODEL: process.env.ARILO_MODEL,
      ARILO_BASE_URL: process.env.ARILO_BASE_URL,
    });

    if (!validated.ok) {
      await ctx.runMutation(internal.agent.runs.recordAgentRun, {
        storeId: args.storeId,
        caseId: args.caseId,
        correlationId: args.correlationId,
        modelId: process.env.ARILO_MODEL?.trim() || "UNCONFIGURED",
        promptVersion: PROMPT_VERSION,
        decisionType: "ERROR",
        summary: validated.message,
        evidenceIds: args.evidenceIds,
        estimatedCostIdr: null,
        latencyMs: 0,
        status: "ERROR",
        errorCode: validated.errorCode,
      });
      return { ok: false as const, errorCode: validated.errorCode, message: validated.message };
    }

    const result = await callWithAriloLock(
      ctx,
      {
        config: validated.config,
        messages: [
          { role: "system", content: REZA_SYSTEM_INSTRUCTIONS },
          { role: "user", content: args.userPrompt },
        ],
        tools: args.includeTools === false ? undefined : REZA_TOOL_DECLARATIONS,
      },
      args.caseId,
    );

    if (!result.ok && !result.attempts.length) {
      await ctx.runMutation(internal.agent.runs.recordAgentRun, {
        storeId: args.storeId,
        caseId: args.caseId,
        correlationId: args.correlationId,
        modelId: result.actualModel,
        promptVersion: PROMPT_VERSION,
        decisionType: "ERROR",
        summary: result.message,
        evidenceIds: args.evidenceIds,
        estimatedCostIdr: null,
        latencyMs: result.latencyMs,
        status: "ERROR",
        errorCode: result.errorCode,
      });
    }
    for (const att of result.attempts) {
      await ctx.runMutation(internal.agent.runs.recordAgentRun, {
        storeId: args.storeId,
        caseId: args.caseId,
        correlationId: `${args.correlationId}#${att.attempt}`,
        modelId: att.actualModel,
        promptVersion: PROMPT_VERSION,
        decisionType:
          att.status === "OK" && result.ok
            ? result.functionCall
              ? `CALL_TOOL:${result.functionCall.name}`
              : "TEXT_RESPONSE"
            : "ERROR",
        summary:
          att.status === "OK" && result.ok
            ? result.functionCall
              ? `Memilih alat ${result.functionCall.name}`
              : (result.text ?? "Respons teks diterima").slice(0, 240)
            : `Percobaan #${att.attempt} gagal (${att.errorCode ?? "ERROR"})`,
        evidenceIds: args.evidenceIds,
        inputTokens: att.inputTokens,
        outputTokens: att.outputTokens,
        totalTokens: att.totalTokens,
        estimatedCostIdr: att.estimatedCostIdr,
        latencyMs: att.latencyMs,
        status: att.status,
        errorCode: att.errorCode,
      });
    }

    return result;
  },
});

export const liveSmokeTest = internalAction({
  args: {},
  handler: async (ctx) => {
    const validated = validateAriloConfig({
      ARILO_API_KEY: process.env.ARILO_API_KEY,
      ARILO_MODEL: process.env.ARILO_MODEL,
      ARILO_BASE_URL: process.env.ARILO_BASE_URL,
    });
    if (!validated.ok) return validated;

    return callWithAriloLock(ctx, {
      config: validated.config,
      messages: [
        { role: "system", content: REZA_SYSTEM_INSTRUCTIONS },
        {
          role: "user",
          content:
            "Dealer A kehabisan stok ThinkBook 14. Saya ingin mencari penawaran pricelist untuk ThinkBook 14 di toko ini. Pilih satu alat yang paling tepat.",
        },
      ],
      tools: REZA_TOOL_DECLARATIONS,
    });
  },
});
