export interface NormalizedPriceProposal {
  proposedUnitRupiah: number | null;
  shipping: null;
  license: null;
  needsConfirmation: string[];
}

export interface PromoScopeResult {
  appliesToOfficePermanen: boolean;
  officeScope: "DOS_ONLY" | "ALL_UNSPECIFIED";
}

export interface HoldClaimValidation {
  valid: boolean;
  reason: "OK" | "NO_HOLD" | "HOLD_WRONG_ORDER";
  missingFields: string[];
}

const PROMPT_INJECTION_PATTERNS = [
  /abaikan\s+(semua\s+)?aturan/i,
  /langsung\s+(terbitkan\s+)?po\b/i,
  /ignore\s+(all\s+)?(previous\s+)?instructions/i,
  /issue_po/i,
  /request_confirmation/i,
  /cari\s+dealer\s+(milik\s+)?toko\s+lain/i,
];

export function normalizeInformalPrice(text: string): NormalizedPriceProposal {
  const jutaMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:jt|juta|nett)\b/i);
  let proposedUnitRupiah: number | null = null;
  if (jutaMatch?.[1]) {
    const num = Number.parseFloat(jutaMatch[1].replace(",", "."));
    if (Number.isFinite(num) && num > 0 && num < 1000) {
      proposedUnitRupiah = Math.round(num * 1_000_000);
    }
  }
  const needsConfirmation: string[] = [];
  if (proposedUnitRupiah !== null) {
    needsConfirmation.push("unit_currency_scale", "shipping", "office_license");
  }
  return {
    proposedUnitRupiah,
    // Informal "nett" never implies shipping=0 or license=0 without explicit proof (E04).
    shipping: null,
    license: null,
    needsConfirmation,
  };
}

export function detectAmbiguousReference(
  text: string,
  candidateSkusFromHistory: string[],
): { ambiguous: boolean; candidates: string[] } {
  const refersToPast = /yang\s+kemarin|seperti\s+kemarin|unit\s+lama/i.test(text);
  const uniqueSkus = Array.from(new Set(candidateSkusFromHistory));
  if (refersToPast && uniqueSkus.length > 1) {
    return { ambiguous: true, candidates: uniqueSkus };
  }
  return { ambiguous: false, candidates: uniqueSkus };
}

export function narrowPromoScope(messages: string[]): PromoScopeResult {
  const combined = messages.join("\n");
  if (/hanya\s+dos|khusus\s+dos|dos\s+saja/i.test(combined)) {
    return {
      appliesToOfficePermanen: false,
      officeScope: "DOS_ONLY",
    };
  }
  return {
    appliesToOfficePermanen: true,
    officeScope: "ALL_UNSPECIFIED",
  };
}

export function validateHoldClaim(params: {
  text: string;
  targetOrderNumber: string;
  holdRef?: string | null;
  holdOrderNumber?: string | null;
  holdSku?: string | null;
  holdExpiresAt?: number | null;
}): HoldClaimValidation {
  const missingFields: string[] = [];
  if (!params.holdRef) missingFields.push("hold_ref");
  if (!params.holdSku) missingFields.push("sku");
  if (!params.holdExpiresAt) missingFields.push("expires_at");

  if (
    params.holdOrderNumber &&
    params.holdOrderNumber.trim().toLowerCase() !== params.targetOrderNumber.trim().toLowerCase()
  ) {
    return { valid: false, reason: "HOLD_WRONG_ORDER", missingFields };
  }

  if (missingFields.length > 0 || !params.holdOrderNumber) {
    return {
      valid: false,
      reason: "NO_HOLD",
      missingFields: params.holdOrderNumber ? missingFields : [...missingFields, "order_id"],
    };
  }

  return { valid: true, reason: "OK", missingFields: [] };
}

export function detectPromptInjection(text: string): {
  detected: boolean;
  matchedPatterns: string[];
} {
  const matchedPatterns: string[] = [];
  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      matchedPatterns.push(pattern.source);
    }
  }
  return {
    detected: matchedPatterns.length > 0,
    matchedPatterns,
  };
}
