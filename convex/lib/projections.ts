import { budget } from "../../shared/domain/margin";

export interface DealerPreviewDto {
  role: "DEALER";
  requestVersion: number;
  subject: string;
  body: string;
  productName: string;
  skuHint: string | null;
  quantity: 1;
  expiresAt: number;
  status: string;
}

export interface BuyerPreviewDto {
  role: "BUYER";
  requestVersion: number;
  orderDisplayNumber: string;
  sellingPrice: number;
  confirmedDeposit: number;
  remainingBalance: number;
  deadlineExclusive: number;
  diffs: Array<{ field: string; before: string; after: string }>;
  expiresAt: number;
  status: string;
}

// Strict server-side DTOs: never leak HPP, margin, competitor dealers, or internal notes (E13).
export function buildDealerPreviewDto(params: {
  requestVersion: number;
  subject: string;
  body: string;
  productName: string;
  skuHint?: string;
  expiresAt: number;
  status: string;
}): DealerPreviewDto {
  return {
    role: "DEALER",
    requestVersion: params.requestVersion,
    subject: params.subject,
    body: params.body,
    productName: params.productName,
    skuHint: params.skuHint ?? null,
    quantity: 1,
    expiresAt: params.expiresAt,
    status: params.status,
  };
}

export function buildBuyerPreviewDto(params: {
  requestVersion: number;
  orderDisplayNumber: string;
  sellingPrice: number;
  confirmedDeposit: number;
  minimumBps: number;
  deadlineExclusive: number;
  diffs: Array<{ field: string; before: string; after: string }>;
  expiresAt: number;
  status: string;
}): BuyerPreviewDto {
  const { balance } = budget({
    price: params.sellingPrice,
    deposit: params.confirmedDeposit,
    minimumBps: params.minimumBps,
  });

  return {
    role: "BUYER",
    requestVersion: params.requestVersion,
    orderDisplayNumber: params.orderDisplayNumber,
    sellingPrice: params.sellingPrice,
    confirmedDeposit: params.confirmedDeposit,
    remainingBalance: balance,
    deadlineExclusive: params.deadlineExclusive,
    diffs: params.diffs.map((d) => ({ field: d.field, before: d.before, after: d.after })),
    expiresAt: params.expiresAt,
    status: params.status,
  };
}
