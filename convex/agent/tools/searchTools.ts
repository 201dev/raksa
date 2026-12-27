import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import type { ToolResultEnvelope } from "../../../shared/schemas/agentTools";

const TOP_N_LIMIT = 10;

// Curated reference catalog for P0 laptop families; family queries return candidates, never single SKU confirmation.
const CURATED_SPEC_CATALOG: ReadonlyArray<{
  sku: string;
  family: string;
  ramGb: number;
  ssdGb: number;
  officeLicense: string;
  warrantyType: string;
  color: string;
}> = [
  {
    sku: "SIM-8-G",
    family: "Slim 3",
    ramGb: 8,
    ssdGb: 512,
    officeLicense: "OHS permanen",
    warrantyType: "resmi",
    color: "abu-abu",
  },
  {
    sku: "SIM-16-G",
    family: "Slim 3",
    ramGb: 16,
    ssdGb: 512,
    officeLicense: "OHS permanen",
    warrantyType: "resmi",
    color: "abu-abu",
  },
  {
    sku: "SIM-16-B",
    family: "Slim 3",
    ramGb: 16,
    ssdGb: 512,
    officeLicense: "OHS permanen",
    warrantyType: "resmi",
    color: "biru",
  },
  {
    sku: "SIM-16-DOS",
    family: "Slim 3",
    ramGb: 16,
    ssdGb: 512,
    officeLicense: "DOS",
    warrantyType: "resmi",
    color: "abu-abu",
  },
];

export async function runSearchDealerHistory(
  ctx: MutationCtx,
  storeId: Id<"stores">,
  readAt: number,
  input: { dealerId: string; phrase: string; fromMs?: number; toMs?: number },
): Promise<ToolResultEnvelope> {
  const dealerId = ctx.db.normalizeId("dealers", input.dealerId);
  const dealer = dealerId && (await ctx.db.get(dealerId));
  if (!dealerId || !dealer || dealer.storeId !== storeId) {
    return { status: "EMPTY", tool: "search_dealer_history", readAt, evidenceRefs: [], data: [] };
  }

  const sources = await ctx.db
    .query("sources")
    .withSearchIndex("search_text", (q) =>
      q.search("rawText", input.phrase).eq("storeId", storeId).eq("dealerId", dealerId),
    )
    .take(TOP_N_LIMIT);

  const filtered = sources.filter((s) => {
    if (input.fromMs !== undefined && s.sourceTime < input.fromMs) return false;
    if (input.toMs !== undefined && s.sourceTime > input.toMs) return false;
    return true;
  });

  if (filtered.length === 0) {
    return { status: "EMPTY", tool: "search_dealer_history", readAt, evidenceRefs: [], data: [] };
  }

  return {
    status: "OK",
    tool: "search_dealer_history",
    readAt,
    evidenceRefs: filtered.map((s) => s._id),
    data: filtered.map((s) => ({
      sourceId: s._id,
      dealerId: s.dealerId,
      title: s.title,
      kind: s.kind,
      sourceTime: s.sourceTime,
      excerpt: (s.rawText ?? "").slice(0, 300),
    })),
  };
}

export async function runSearchPricelist(
  ctx: MutationCtx,
  storeId: Id<"stores">,
  readAt: number,
  input: { dealerId?: string; query: string },
): Promise<ToolResultEnvelope> {
  const term = input.query.trim();
  const dealerId = input.dealerId ? ctx.db.normalizeId("dealers", input.dealerId) : null;
  if (input.dealerId && !dealerId)
    return { status: "EMPTY", tool: "search_pricelist", readAt, evidenceRefs: [], data: [] };
  const exact = ctx.db
    .query("offers")
    .withIndex("by_store_sku", (q) => q.eq("storeId", storeId).eq("sku", term));
  const matches = await (dealerId ? exact.filter((q) => q.eq(q.field("dealerId"), dealerId)) : exact).take(
    TOP_N_LIMIT,
  );
  const offers = matches.length
    ? matches
    : await ctx.db
        .query("offers")
        .withSearchIndex("search_product", (q) => {
          const search = q.search("productName", term).eq("storeId", storeId);
          return dealerId ? search.eq("dealerId", dealerId) : search;
        })
        .take(TOP_N_LIMIT);

  if (offers.length === 0) {
    return { status: "EMPTY", tool: "search_pricelist", readAt, evidenceRefs: [], data: [] };
  }

  return {
    status: "OK",
    tool: "search_pricelist",
    readAt,
    evidenceRefs: offers.map((o) => o._id),
    data: offers.map((o) => ({
      offerId: o._id,
      dealerId: o.dealerId,
      sku: o.sku,
      productName: o.productName,
      availabilityStatus: o.availabilityStatus,
      version: o.version,
      costUnit: o.costUnit,
      costShipping: o.costShipping,
      costLicense: o.costLicense,
      costOther: o.costOther,
      readyAt: o.readyAt,
      priceExpiresAt: o.priceExpiresAt,
      claimIds: o.claimIds,
    })),
  };
}

export async function runLookupProductSpec(
  ctx: MutationCtx,
  storeId: Id<"stores">,
  readAt: number,
  input: { exactCode: string },
): Promise<ToolResultEnvelope> {
  const code = input.exactCode.trim();
  const codeLower = code.toLowerCase();

  const exactCatalog = CURATED_SPEC_CATALOG.find((c) => c.sku.toLowerCase() === codeLower);
  const storeClaims = await ctx.db
    .query("claims")
    .withIndex("by_store_sku", (q) => q.eq("storeId", storeId).eq("skuScope", code))
    .take(TOP_N_LIMIT);

  if (exactCatalog || storeClaims.length > 0) {
    return {
      status: "OK",
      tool: "lookup_product_spec",
      readAt,
      evidenceRefs: storeClaims.map((c) => c._id),
      data: {
        matchType: "EXACT",
        confirmed: true,
        spec: exactCatalog ?? null,
        storeClaims: storeClaims.map((c) => ({
          claimId: c._id,
          field: c.field,
          value: c.value,
          locator: c.locator,
          status: c.status,
        })),
      },
    };
  }

  const familyMatches = CURATED_SPEC_CATALOG.filter(
    (c) => c.family.toLowerCase().includes(codeLower) || codeLower.includes(c.family.toLowerCase()),
  );
  if (familyMatches.length > 0) {
    return {
      status: "OK",
      tool: "lookup_product_spec",
      readAt,
      evidenceRefs: [],
      data: {
        matchType: "FAMILY_CANDIDATES",
        confirmed: false,
        candidates: familyMatches,
      },
    };
  }

  return { status: "EMPTY", tool: "lookup_product_spec", readAt, evidenceRefs: [], data: null };
}

export async function runGetPreviousInvoice(
  ctx: MutationCtx,
  storeId: Id<"stores">,
  readAt: number,
  input: { dealerId: string; productRef: string },
): Promise<ToolResultEnvelope> {
  const dealerId = ctx.db.normalizeId("dealers", input.dealerId);
  const dealer = dealerId && (await ctx.db.get(dealerId));
  if (!dealerId || !dealer || dealer.storeId !== storeId) {
    return { status: "EMPTY", tool: "get_previous_invoice", readAt, evidenceRefs: [], data: [] };
  }

  // shortcut: 100 sumber terakhir per dealer, gunakan indeks khusus saat riwayat bertambah.
  const invoices = await ctx.db
    .query("sources")
    .withIndex("by_store_dealer_time", (q) => q.eq("storeId", storeId).eq("dealerId", dealerId))
    .order("desc")
    .take(100);

  const refLower = input.productRef.trim().toLowerCase();
  const matches = invoices
    .filter(
      (s) =>
        s.kind === "INVOICE" &&
        ((s.rawText ?? "").toLowerCase().includes(refLower) || s.title.toLowerCase().includes(refLower)),
    )
    .slice(0, TOP_N_LIMIT);

  if (matches.length === 0) {
    return { status: "EMPTY", tool: "get_previous_invoice", readAt, evidenceRefs: [], data: [] };
  }

  return {
    status: "OK",
    tool: "get_previous_invoice",
    readAt,
    evidenceRefs: matches.map((m) => m._id),
    data: matches.map((m) => ({
      sourceId: m._id,
      title: m.title,
      sourceTime: m.sourceTime,
      stockStatus: "HISTORICAL_ONLY" as const,
      excerpt: (m.rawText ?? "").slice(0, 300),
    })),
  };
}
