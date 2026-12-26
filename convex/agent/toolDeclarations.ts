import type { AllowedRezaTool } from "../../shared/schemas/agentDecision";

export const FORBIDDEN_MODEL_TOOLS = ["request_confirmation", "issue_po"] as const;

export interface AriloToolDeclaration {
  type: "function";
  function: {
    name: AllowedRezaTool;
    description: string;
    parameters: {
      type: "object";
      properties: Record<string, unknown>;
      required: string[];
      additionalProperties: false;
    };
  };
}

export const REZA_TOOL_DECLARATIONS: readonly AriloToolDeclaration[] = [
  {
    type: "function",
    function: {
      name: "search_dealer_history",
      description: "Cari potongan riwayat chat atau catatan dealer berdasarkan frasa dan rentang waktu.",
      parameters: {
        type: "object",
        properties: {
          dealerId: { type: "string" },
          phrase: { type: "string" },
          fromMs: { type: "integer" },
          toMs: { type: "integer" },
        },
        required: ["dealerId", "phrase"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_pricelist",
      description: "Cari penawaran pricelist dalam toko berdasarkan model atau SKU, opsional terfilter dealer.",
      parameters: {
        type: "object",
        properties: {
          dealerId: { type: "string" },
          query: { type: "string" },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "lookup_product_spec",
      description: "Lihat spesifikasi referensi terkurasi berdasarkan kode produk tepat.",
      parameters: {
        type: "object",
        properties: {
          exactCode: { type: "string" },
        },
        required: ["exactCode"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_previous_invoice",
      description: "Lihat riwayat varian dan lisensi dari invoice sebelumnya tanpa mengasumsikan stok saat ini.",
      parameters: {
        type: "object",
        properties: {
          dealerId: { type: "string" },
          productRef: { type: "string" },
        },
        required: ["dealerId", "productRef"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "compare_evidence",
      description: "Bandingkan beberapa klaim bukti pada bidang dan cakupan SKU tertentu untuk mendeteksi konflik.",
      parameters: {
        type: "object",
        properties: {
          claimIds: { type: "array", items: { type: "string" } },
          field: { type: "string" },
          skuScope: { type: "string" },
        },
        required: ["claimIds", "field", "skuScope"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "evaluate_offer",
      description: "Evaluasi kandidat penawaran menggunakan pemeriksa deterministik HPP, margin, tenggat, dan hold.",
      parameters: {
        type: "object",
        properties: {
          offerId: { type: "string" },
          offerVersion: { type: "integer" },
          baseRevision: { type: "integer" },
        },
        required: ["offerId", "offerVersion", "baseRevision"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "draft_clarification",
      description: "Simpan draf pertanyaan klarifikasi internal berversi untuk ditinjau pemilik. Tidak mengirim pesan.",
      parameters: {
        type: "object",
        properties: {
          recipientId: { type: "string" },
          missingFields: { type: "array", items: { type: "string" } },
          evidenceIds: { type: "array", items: { type: "string" } },
          text: { type: "string" },
        },
        required: ["recipientId", "missingFields", "evidenceIds", "text"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "propose_recovery",
      description: "Susun usulan rencana pemulihan internal untuk ditinjau pemilik. Tidak menerbitkan PO.",
      parameters: {
        type: "object",
        properties: {
          candidateId: { type: "string" },
          evidenceIds: { type: "array", items: { type: "string" } },
          diff: {
            type: "array",
            items: {
              type: "object",
              properties: {
                field: { type: "string" },
                before: { type: "string" },
                after: { type: "string" },
                requiresBuyerConsent: { type: "boolean" },
              },
              required: ["field", "before", "after", "requiresBuyerConsent"],
              additionalProperties: false,
            },
          },
        },
        required: ["candidateId", "evidenceIds", "diff"],
        additionalProperties: false,
      },
    },
  },
] as const;
