export interface AriloConfig {
  apiKey: string;
  model: string;
  baseUrl: string;
}

export interface AriloTextMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id?: string;
}

// Placeholder verified-tariff table in IDR per 1M tokens (update once final Arilo tariff is frozen).
export const ARILO_GLM53_FLASH_TARIFF_IDR_PER_1M = {
  input: 1_500,
  output: 6_000,
} as const;

const GLM_53_FLASH_PATTERN = /^glm-5\.3-flash$/;

export function validateAriloConfig(env: {
  ARILO_API_KEY?: string;
  ARILO_MODEL?: string;
  ARILO_BASE_URL?: string;
}): { ok: true; config: AriloConfig } | { ok: false; errorCode: "MODEL_CONFIG_ERROR"; message: string } {
  const apiKey = env.ARILO_API_KEY?.trim() ?? "";
  const model = env.ARILO_MODEL?.trim() ?? "";
  const baseUrl = (env.ARILO_BASE_URL?.trim() || "https://api.arilo.id/v1").replace(/\/+$/, "");

  if (!apiKey) {
    return {
      ok: false,
      errorCode: "MODEL_CONFIG_ERROR",
      message: "Konfigurasi ARILO_API_KEY belum diisi di environment backend Convex.",
    };
  }
  if (!model) {
    return {
      ok: false,
      errorCode: "MODEL_CONFIG_ERROR",
      message: "Konfigurasi ARILO_MODEL belum diisi di environment backend Convex.",
    };
  }
  if (baseUrl !== "https://api.arilo.id/v1" || !GLM_53_FLASH_PATTERN.test(model)) {
    return {
      ok: false,
      errorCode: "MODEL_CONFIG_ERROR",
      message: `ID model '${model}' tidak sesuai target P0 (wajib GLM 5.3 Flash di Arilo).`,
    };
  }

  return { ok: true, config: { apiKey, model, baseUrl } };
}

export function assertTextOnlyMessages(messages: unknown[]): asserts messages is AriloTextMessage[] {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("NON_TEXT_INPUT: Daftar pesan tidak boleh kosong.");
  }
  for (const msg of messages) {
    if (!msg || typeof msg !== "object") {
      throw new Error("NON_TEXT_INPUT: Format pesan tidak valid.");
    }
    const candidate = msg as Record<string, unknown>;
    if (typeof candidate.content !== "string") {
      throw new Error("NON_TEXT_INPUT: P0 hanya mengizinkan masukan teks (content harus string).");
    }
    if ("image_url" in candidate || "audio" in candidate || "file" in candidate) {
      throw new Error("NON_TEXT_INPUT: Masukan media/nonteks tidak diizinkan untuk P0.");
    }
  }
}

export function estimateCostIdr(
  inputTokens: number | undefined,
  outputTokens: number | undefined,
): number | null {
  if (
    inputTokens === undefined ||
    outputTokens === undefined ||
    !Number.isFinite(inputTokens) ||
    !Number.isFinite(outputTokens)
  ) {
    return null;
  }
  const inputCost = (inputTokens * ARILO_GLM53_FLASH_TARIFF_IDR_PER_1M.input) / 1_000_000;
  const outputCost = (outputTokens * ARILO_GLM53_FLASH_TARIFF_IDR_PER_1M.output) / 1_000_000;
  return Math.ceil(inputCost + outputCost);
}
