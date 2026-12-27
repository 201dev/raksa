import { describe, expect, it } from "vitest";
import { decideDeterministicPreStep } from "../../convex/agent/orchestratorStep";
import type { OfferCandidate, OrderRequirements } from "../../shared/schemas/domain";

const NOW = 1_767_000_000_000;
const DEADLINE = NOW + 48 * 3_600_000;

const req: OrderRequirements = {
  orderId: "RQ-0281",
  terms: { price: 10_000_000, deposit: 2_000_000, minimumBps: 600 },
  deadlineExclusive: DEADLINE,
  minRamGb: 16,
  officeLicense: "OHS permanen",
  warrantyType: "resmi",
  color: "abu-abu",
  negotiableWithConsent: ["color"],
};

function makeOffer(overrides: Partial<OfferCandidate> = {}): OfferCandidate {
  return {
    id: "off-1",
    dealerId: "dlr-c",
    sku: "SIM-16-G",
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
      holdId: "h-1",
      dealerId: "dlr-c",
      orderId: "RQ-0281",
      sku: "SIM-16-G",
      ref: "HLD-1",
      quantity: 1,
      expiresAt: NOW + 6 * 3_600_000,
      status: "ACTIVE",
    },
    ...overrides,
  };
}

describe("adaptive recovery pre-step: shortcut E01, buyer rejection E08, stagnation & all-rejected E12 (#50)", () => {
  it("langsung SHORTCUT_PROPOSE tanpa panggil model saat kandidat ELIGIBLE lengkap tersedia (E01)", () => {
    const res = decideDeterministicPreStep({
      requirements: req,
      candidates: [makeOffer()],
      rejectedColorValues: [],
      serverNowMs: NOW,
      stagnantSteps: 0,
    });
    expect(res.action).toBe("SHORTCUT_PROPOSE");
    expect(res.candidateId).toBe("off-1");
  });

  it("melewati kandidat warna yang sudah ditolak pembeli dan beralih ke ESCALATE jika tak ada alternatif (E08)", () => {
    const res = decideDeterministicPreStep({
      requirements: req,
      candidates: [makeOffer({ color: "biru" })],
      rejectedColorValues: ["biru"],
      serverNowMs: NOW,
      stagnantSteps: 0,
    });
    expect(res.action).toBe("ESCALATE");
  });

  it("berhenti aman ke ESCALATE setelah 2 langkah tanpa informasi baru atau saat semua kandidat REJECTED (E12)", () => {
    expect(
      decideDeterministicPreStep({
        requirements: req,
        candidates: [makeOffer({ hold: null })],
        rejectedColorValues: [],
        serverNowMs: NOW,
        stagnantSteps: 2,
      }).action,
    ).toBe("ESCALATE");

    expect(
      decideDeterministicPreStep({
        requirements: req,
        candidates: [makeOffer({ cost: { unit: 9_800_000, shipping: 0, license: 0, other: 0 } })],
        rejectedColorValues: [],
        serverNowMs: NOW,
        stagnantSteps: 0,
      }).action,
    ).toBe("ESCALATE");
  });
});
