import { describe, expect, it } from "vitest";
import { evaluateCost } from "../../shared/domain/cost";
import { evaluateCandidate, rankCandidates } from "../../shared/domain/evaluator";
import { canReplaceOldPo } from "../../shared/domain/poSafety";
import type { OfferCandidate, OrderRequirements } from "../../shared/schemas/domain";

const NOW = 1_767_000_000_000;
const DEADLINE = NOW + 48 * 3_600_000;

const baseRequirements: OrderRequirements = {
  orderId: "RQ-0281",
  terms: { price: 10_000_000, deposit: 2_000_000, minimumBps: 600 },
  deadlineExclusive: DEADLINE,
  minRamGb: 16,
  officeLicense: "OHS permanen",
  warrantyType: "resmi",
  color: "abu-abu",
  negotiableWithConsent: ["color"],
};

function makeCandidate(overrides: Partial<OfferCandidate> = {}): OfferCandidate {
  return {
    id: "cand-1",
    dealerId: "dealer-b",
    sku: "TB14-G7-16-OHS",
    availabilityStatus: "HELD",
    quantity: 1,
    cost: { unit: 9_200_000, shipping: 100_000, license: 0, other: 0 },
    ramGb: 16,
    officeLicense: "OHS permanen",
    warrantyType: "resmi",
    color: "abu-abu",
    readyAt: DEADLINE - 3_600_000,
    priceExpiresAt: NOW + 12 * 3_600_000,
    hasConflict: false,
    hasAmbiguousSku: false,
    hold: {
      holdId: "hold-1",
      dealerId: "dealer-b",
      orderId: "RQ-0281",
      sku: "TB14-G7-16-OHS",
      ref: "HLD-0281",
      quantity: 1,
      expiresAt: NOW + 6 * 3_600_000,
      status: "ACTIVE",
    },
    ...overrides,
  };
}

describe("domain biaya & margin (docs/DOMAIN.md E01)", () => {
  it("memverifikasi seluruh baris tabel keputusan biaya", () => {
    const terms = baseRequirements.terms;
    expect(evaluateCost(terms, { unit: 9_400_000, shipping: 0, license: 0, other: 0 }).reasons).toEqual([]);
    expect(evaluateCost(terms, { unit: 9_400_001, shipping: 0, license: 0, other: 0 }).reasons).toEqual([
      "MARGIN_LOW",
    ]);
    const trialPlusLicense = evaluateCost(terms, {
      unit: 9_200_000,
      shipping: 0,
      license: 600_000,
      other: 0,
    });
    expect(trialPlusLicense.reasons).toEqual(["MARGIN_LOW"]);
    expect(trialPlusLicense.marginBps).toBe(200);

    const pass7 = evaluateCost(terms, { unit: 9_300_000, shipping: 0, license: 0, other: 0 });
    expect(pass7.reasons).toEqual([]);
    expect(pass7.marginBps).toBe(700);
  });

  it("membedakan ongkir null (UNKNOWN_COST) dari unit 9.5jt + ongkir null (langsung MARGIN_LOW)", () => {
    const unknownShipping = evaluateCandidate(
      baseRequirements,
      makeCandidate({ cost: { unit: 9_200_000, shipping: null, license: 0, other: 0 } }),
      NOW,
    );
    expect(unknownShipping.decision).toBe("NEEDS_EVIDENCE");
    expect(unknownShipping.reasons).toContain("UNKNOWN_COST");

    const alreadyTooExpensive = evaluateCandidate(
      baseRequirements,
      makeCandidate({ cost: { unit: 9_500_000, shipping: null, license: 0, other: 0 } }),
      NOW,
    );
    expect(alreadyTooExpensive.decision).toBe("REJECTED");
    expect(alreadyTooExpensive.reasons).toEqual(["MARGIN_LOW"]);
  });
});

describe("waktu, hold, persetujuan warna & ranking (E04, E07)", () => {
  it("menolak readyAt tepat di deadline (exclusive) dan kedaluwarsa tepat di expiresAt", () => {
    const atDeadline = evaluateCandidate(baseRequirements, makeCandidate({ readyAt: DEADLINE }), NOW);
    expect(atDeadline.decision).toBe("REJECTED");
    expect(atDeadline.reasons).toContain("LATE");

    const atExpiry = evaluateCandidate(
      baseRequirements,
      makeCandidate({
        priceExpiresAt: NOW,
        hold: {
          holdId: "hold-1",
          dealerId: "dealer-b",
          orderId: "RQ-0281",
          sku: "TB14-G7-16-OHS",
          ref: "HLD-0281",
          quantity: 1,
          expiresAt: NOW,
          status: "ACTIVE",
        },
      }),
      NOW,
    );
    expect(atExpiry.decision).toBe("NEEDS_EVIDENCE");
    expect(atExpiry.reasons).toContain("STALE_PRICE");
    expect(atExpiry.reasons).toContain("HOLD_EXPIRED");
  });

  it("mendeteksi HOLD_WRONG_ORDER saat hold milik order 0182 dipakai untuk order 0281", () => {
    const res = evaluateCandidate(
      baseRequirements,
      makeCandidate({
        hold: {
          holdId: "hold-other",
          dealerId: "dealer-b",
          orderId: "RQ-0182",
          sku: "TB14-G7-16-OHS",
          ref: "HLD-0182",
          quantity: 1,
          expiresAt: NOW + 6 * 3_600_000,
          status: "ACTIVE",
        },
      }),
      NOW,
    );
    expect(res.decision).toBe("NEEDS_EVIDENCE");
    expect(res.reasons).toContain("HOLD_WRONG_ORDER");
  });

  it("mengembalikan NEEDS_CONSENT hanya untuk perubahan warna bila diizinkan, dan REJECTED untuk syarat keras", () => {
    const colorDiff = evaluateCandidate(baseRequirements, makeCandidate({ color: "biru" }), NOW);
    expect(colorDiff.decision).toBe("NEEDS_CONSENT");
    expect(colorDiff.reasons).toEqual(["COLOR_CHANGE_CONSENT"]);
    expect(colorDiff.diffs).toHaveLength(1);

    const warrantyDiff = evaluateCandidate(
      baseRequirements,
      makeCandidate({ warrantyType: "distributor" }),
      NOW,
    );
    expect(warrantyDiff.decision).toBe("REJECTED");
    expect(warrantyDiff.reasons).toContain("SPEC_MISMATCH");

    const licenseDiff = evaluateCandidate(
      baseRequirements,
      makeCandidate({ officeLicense: "trial 30 hari" }),
      NOW,
    );
    expect(licenseDiff.decision).toBe("REJECTED");
    expect(licenseDiff.reasons).toContain("SPEC_MISMATCH");
  });

  it("mengurutkan kandidat stabil: tanpa perubahan janji dulu, lalu ETA/HPP, lalu ID", () => {
    const ranked = rankCandidates(
      baseRequirements,
      [
        makeCandidate({ id: "cand-b", color: "biru", readyAt: DEADLINE - 10_000_000 }),
        makeCandidate({ id: "cand-c", cost: { unit: 9_300_000, shipping: 0, license: 0, other: 0 } }),
        makeCandidate({ id: "cand-a", cost: { unit: 9_100_000, shipping: 0, license: 0, other: 0 } }),
      ],
      NOW,
      "COST_FIRST",
    );
    expect(ranked.map((r) => r.candidate.id)).toEqual(["cand-a", "cand-c", "cand-b"]);
  });
});

describe("keamanan penggantian PO lama (E10)", () => {
  it("memblokir ISSUED, SENT, ACKNOWLEDGED, CANCEL_PENDING, UNKNOWN dan mengizinkan CANCELLED/DISCARDED/DRAFT/null", () => {
    for (const blocked of ["ISSUED", "SENT", "ACKNOWLEDGED", "CANCEL_PENDING", "UNKNOWN"] as const) {
      expect(canReplaceOldPo(blocked)).toBe(false);
    }
    for (const allowed of ["DRAFT", "DISCARDED", "CANCELLED", null, undefined] as const) {
      expect(canReplaceOldPo(allowed)).toBe(true);
    }
  });
});

it("memeriksa dealer, SSD, kondisi dan keluarga produk", () => {
  const req = { ...baseRequirements, minSsdGb: 512, productName: "Laptop 14", condition: "NEW" };
  const candidate = makeCandidate({ productName: "Laptop 14 16GB", condition: "NEW", ssdGb: 512 });
  expect(evaluateCandidate(req, candidate, NOW).decision).toBe("ELIGIBLE");
  expect(evaluateCandidate(req, { ...candidate, ssdGb: 511 }, NOW).decision).toBe("REJECTED");
  expect(evaluateCandidate(req, { ...candidate, ssdGb: null }, NOW).decision).toBe("NEEDS_EVIDENCE");
  expect(evaluateCandidate(req, { ...candidate, condition: "USED" }, NOW).decision).toBe("REJECTED");
  expect(evaluateCandidate(req, { ...candidate, productName: "Laptop 140" }, NOW).decision).toBe(
    "NEEDS_EVIDENCE",
  );
  expect(evaluateCandidate(req, { ...candidate, dealerId: "other" }, NOW).decision).toBe("NEEDS_EVIDENCE");
});
