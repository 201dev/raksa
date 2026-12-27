import { checkProduct } from "./evaluator";
import { z } from "zod";
import { evaluateCost } from "./cost";
import { isBeforeDeadline, isNotExpired } from "./timing";
import { CostBreakdownSchema, type CostBreakdown, type ReasonCode } from "../schemas/domain";
import { rupiah } from "../schemas/order";
import { AVAILABILITY_STATUSES, type AvailabilityStatus } from "../schemas/statuses";

export const PRE_DEPOSIT_STATUSES = ["GUGUR", "PERLU_KLARIFIKASI", "LOLOS_PEMERIKSAAN_AWAL"] as const;
export type PreDepositStatus = (typeof PRE_DEPOSIT_STATUSES)[number];

export const PreDepositInputSchema = z.strictObject({
  targetPrice: rupiah.positive(),
  minimumBps: z.int().min(0).max(10000),
  deadlineExclusive: z.int().positive(),
  minRamGb: z.int().positive(),
  minSsdGb: z.int().positive().optional(),
  productName: z.string().trim().min(1).optional(),
  condition: z.string().trim().min(1).optional(),
  officeLicense: z.string().min(1),
  warrantyType: z.string().min(1),
  color: z.string().min(1),
  negotiableWithConsent: z.array(z.string()).default([]),
});
export type PreDepositRequirements = z.infer<typeof PreDepositInputSchema>;

export const PreDepositOfferSchema = z.strictObject({
  offerId: z.string().min(1),
  sku: z.string().min(1),
  condition: z.string().min(1),
  availabilityStatus: z.enum(AVAILABILITY_STATUSES),
  quantity: z.int().nonnegative(),
  cost: CostBreakdownSchema,
  ramGb: z.int().nonnegative().nullable(),
  ssdGb: z.int().positive().nullish(),
  productName: z.string().optional(),
  officeLicense: z.string().min(1).nullable(),
  warrantyType: z.string().min(1).nullable(),
  color: z.string().min(1).nullable(),
  readyAt: z.int().positive().nullable(),
  priceExpiresAt: z.int().positive().nullable(),
  hasConflict: z.boolean().default(false),
  hasAmbiguousSku: z.boolean().default(false),
});
export type PreDepositOffer = z.infer<typeof PreDepositOfferSchema>;

export interface PreDepositResult {
  offerId: string;
  status: PreDepositStatus;
  reasons: ReasonCode[];
  reservationStatus: AvailabilityStatus;
  maxCost: number;
  knownCost: number;
  totalCost: number | null;
  marginBps: number | null;
  questionsToAsk: string[];
  checkedAt: number;
  staleAfter: number | null;
}

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

export function evaluatePreDeposit(
  rawRequirements: PreDepositRequirements,
  rawOffer: PreDepositOffer,
  serverNowMs: number,
): PreDepositResult {
  const req = PreDepositInputSchema.parse(rawRequirements);
  const offer = PreDepositOfferSchema.parse(rawOffer);

  const hardRejects: ReasonCode[] = [];
  const clarifications: ReasonCode[] = [];
  const questions: string[] = [];

  if (
    offer.availabilityStatus === "UNAVAILABLE" ||
    offer.availabilityStatus === "EXPIRED" ||
    offer.quantity < 1
  ) {
    hardRejects.push("OUT_OF_STOCK");
  }

  // Deposit is 0 purely for pre-deposit budget calculation; no payment is written.
  const costEval = evaluateCost(
    { price: req.targetPrice, deposit: 0, minimumBps: req.minimumBps },
    offer.cost as CostBreakdown,
  );
  for (const r of costEval.reasons) {
    if (r === "MARGIN_LOW") {
      hardRejects.push(r);
    } else {
      clarifications.push(r);
      questions.push(
        `Konfirmasi rincian biaya yang belum diketahui: ${costEval.unknownCostFields.join(", ")}.`,
      );
    }
  }

  if (offer.readyAt === null) {
    clarifications.push("UNKNOWN_ETA");
    questions.push("Konfirmasi tanggal dan jam unit siap diambil di toko.");
  } else if (!isBeforeDeadline(offer.readyAt, req.deadlineExclusive)) {
    hardRejects.push("LATE");
  }

  const mismatch = checkProduct(req, offer);
  if (mismatch === "SPEC_MISMATCH") hardRejects.push(mismatch);
  if (mismatch === "CONFLICT") {
    clarifications.push(mismatch);
    questions.push("Konfirmasi model, kondisi barang dan kapasitas SSD.");
  }
  if (serverNowMs >= req.deadlineExclusive) hardRejects.push("LATE");
  if (offer.ramGb !== null && offer.ramGb < req.minRamGb) {
    hardRejects.push("SPEC_MISMATCH");
  }
  if (offer.officeLicense !== null && normalize(offer.officeLicense) !== normalize(req.officeLicense)) {
    hardRejects.push("SPEC_MISMATCH");
  }
  if (offer.warrantyType !== null && normalize(offer.warrantyType) !== normalize(req.warrantyType)) {
    hardRejects.push("SPEC_MISMATCH");
  }
  if (offer.color !== null && normalize(offer.color) !== normalize(req.color)) {
    const colorAllowed = req.negotiableWithConsent.some((f) => normalize(f) === "color");
    if (!colorAllowed) {
      hardRejects.push("SPEC_MISMATCH");
    } else {
      clarifications.push("COLOR_CHANGE_CONSENT");
      questions.push(
        `Konfirmasi ke pembeli apakah perubahan warna (${req.color} -> ${offer.color}) dapat diterima sebelum DP.`,
      );
    }
  }

  if (offer.priceExpiresAt === null || !isNotExpired(serverNowMs, offer.priceExpiresAt)) {
    clarifications.push("STALE_PRICE");
    questions.push("Konfirmasi apakah harga penawaran masih berlaku sampai transaksi.");
  }

  if (offer.availabilityStatus === "LISTED") {
    clarifications.push("NO_HOLD");
    questions.push(
      `Stok untuk SKU ${offer.sku} baru tercatat LISTED. Konfirmasi ketersediaan unit dan opsi hold sebelum menerima DP.`,
    );
  }

  if (offer.hasConflict) {
    clarifications.push("CONFLICT");
    questions.push("Ada perbedaan klaim antar sumber; verifikasi detail terbaru ke dealer.");
  }
  if (offer.hasAmbiguousSku) {
    clarifications.push("AMBIGUOUS_SKU");
    questions.push("Konfirmasi kode SKU persis agar varian tidak tertukar.");
  }
  if (
    offer.ramGb === null ||
    offer.officeLicense === null ||
    offer.warrantyType === null ||
    offer.color === null
  ) {
    clarifications.push("CONFLICT");
    questions.push("Lengkapi konfirmasi spesifikasi (RAM, lisensi Office, garansi, warna).");
  }

  const status: PreDepositStatus =
    hardRejects.length > 0
      ? "GUGUR"
      : clarifications.length > 0
        ? "PERLU_KLARIFIKASI"
        : "LOLOS_PEMERIKSAAN_AWAL";

  const reasons = Array.from(new Set([...hardRejects, ...clarifications]));

  return {
    offerId: offer.offerId,
    status,
    reasons,
    reservationStatus: offer.availabilityStatus,
    maxCost: costEval.maxCost,
    knownCost: costEval.knownCost,
    totalCost: costEval.totalCost,
    marginBps: costEval.marginBps,
    questionsToAsk: hardRejects.length > 0 ? [] : Array.from(new Set(questions)),
    checkedAt: serverNowMs,
    staleAfter: offer.priceExpiresAt,
  };
}
