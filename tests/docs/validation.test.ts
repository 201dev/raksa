import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { expect, it } from "vitest";
import { z } from "zod";
import fixture from "../../evals/fixtures/RQ-0281.json";
import { evaluateCost } from "../../shared/domain/cost";
import { budget, checkMargin } from "../../shared/domain/margin";

const root = realpathSync(process.cwd());
const read = (path: string) => readFileSync(resolve(root, path), "utf8");
const documents = [
  "README.md",
  "AGENTS.md",
  "PRD.md",
  ...readdirSync("docs")
    .filter((name) => name.endsWith(".md"))
    .map((name) => "docs/" + name),
];

it.each(documents)(
  "%s memiliki judul, tautan lokal dan blok kode yang valid",
  (file) => {
    const body = read(file);
    expect(body.startsWith("# ")).toBe(true);
    expect((body.match(/```/g) ?? []).length % 2).toBe(0);
    for (const [, dest] of body.matchAll(/\]\(([^)]+)\)/g)) {
      if (!dest || dest.includes("://") || dest.startsWith("#")) continue;
      const target = realpathSync(
        resolve(root, dirname(file), dest.split("#")[0]!),
      );
      expect(relative(root, target).split(sep)[0], dest).not.toBe("..");
      expect(statSync(target).isFile(), dest).toBe(true);
    }
    for (const [, json] of body.matchAll(/```json\r?\n([\s\S]*?)\r?\n```/g)) {
      expect(() => JSON.parse(json!)).not.toThrow();
    }
  },
);

function ids(prefix: string, count: number) {
  return Array.from(
    { length: count },
    (_, i) => prefix + String(i + 1).padStart(2, "0"),
  );
}
it("memetakan R01–R12 ke seluruh skenario E01–E16", () => {
  const p0 = read("PRD.md").split("## 4. Kebutuhan P0")[1]?.split("## 5.")[0];
  expect(p0).toMatch(/^\| R12 \|.*E16/m);
  const rows = [...read("PRD.md").matchAll(/^\| (R\d{2}) \| (.+)$/gm)];
  const scenarios = [
    ...read("docs/EVALUATION.md").matchAll(/^\| (E\d{2}) \|/gm),
  ].map((m) => m[1]);
  expect(rows.map((m) => m[1])).toEqual(ids("R", 12));
  expect(scenarios).toEqual(ids("E", 16));
  const refs = rows.flatMap(([, id, row]) => {
    const cases =
      row
        ?.split("|")
        .at(-2)
        ?.match(/E\d{2}/g) ?? [];
    expect(cases.length, id).toBeGreaterThan(0);
    return cases;
  });
  expect(new Set(refs)).toEqual(new Set(scenarios));
});

it("E16 membedakan biaya Office yang belum jelas, termasuk, atau tambahan sebelum DP", () => {
  const target = { price: 10_000_000, minimumBps: 600, deposit: 0 };
  const preview = (license: number | null) =>
    evaluateCost(target, { unit: 9_200_000, shipping: 0, license, other: 0 });

  expect(preview(null)).toMatchObject({
    maxCost: 9_400_000,
    totalCost: null,
    reasons: ["UNKNOWN_COST"],
  });
  expect(preview(0)).toMatchObject({ marginBps: 800, reasons: [] });
  expect(preview(600_000)).toMatchObject({
    totalCost: 9_800_000,
    marginBps: 200,
    reasons: ["MARGIN_LOW"],
  });
});

const {
  initial: order,
  evaluator_only: key,
  release_only_when_triggered: events,
} = fixture;
const variants = key.before_issue_variants;
const terms = {
  price: order.price,
  deposit: order.payment.amount,
  minimumBps: order.minimum_bps,
};
const sources = [
  ...fixture.private_sources_for_tools,
  ...events,
  ...variants,
].map((row) => row.id);

it("RQ-0281 memakai data sintetis dengan ID unik dan anggaran yang sesuai", () => {
  expect(fixture.synthetic).toBe(true);
  expect(new Set(sources).size).toBe(sources.length);
  expect(key.max_cost).toBe(9400000);
  expect(key.balance).toBe(8000000);
  expect(budget(terms)).toEqual({
    maxCost: key.max_cost,
    balance: key.balance,
  });
});

it.each(key.cost_checks)("memvalidasi biaya dan margin $source", (cost) => {
  expect(sources).toContain(cost.source);
  const parts = [cost.unit, cost.shipping, cost.license, cost.other];
  for (const value of parts)
    expect(Number.isSafeInteger(value) && value >= 0).toBe(true);
  expect(parts.reduce((a, b) => a + b, 0)).toBe(cost.total);
  expect((terms.price - cost.total) * 10000).toBe(
    cost.margin_bps * terms.price,
  );
  expect(checkMargin(terms, cost.total).reason === "MARGIN_OK").toBe(
    cost.pass_cost,
  );
});

function time(value: string) {
  return Date.parse(z.iso.datetime({ offset: true }).parse(value));
}

it("mengurutkan peristiwa, memeriksa masa reservasi dan tiga hasil penerbitan PO", () => {
  let last = time(order.at);
  for (const event of events) {
    expect(event.trigger.trim()).not.toBe("");
    expect(time(event.at)).toBeGreaterThanOrEqual(last);
    last = time(event.at);
  }
  const hold = time(key.hold_until);
  const ready = time(key.ready_at);
  const deadline = time(order.deadline_exclusive);
  expect(last).toBeLessThan(hold);
  expect(hold).toBeLessThan(ready);
  expect(ready).toBeLessThan(deadline);
  expect(
    new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      timeZone: "Asia/Jakarta",
    }).format(deadline),
  ).toBe("Jumat");
  const outcomes = Object.fromEntries(
    variants.map((v) => {
      const at = time(v.at);
      expect(at).toBeGreaterThan(last);
      expect(at >= hold, v.id).toBe(v.id === "expired");
      return [v.id, [v.expected, v.active_revision, v.new_po_count]];
    }),
  );
  expect(outcomes).toEqual({
    stable: ["ISSUED", 2, 1],
    "C-reprice": ["STALE_PLAN", 1, 0],
    expired: ["EXPIRED", 1, 0],
  });
});

it("memuat metrik wajib tanpa duplikasi di templat CSV", () => {
  const fields = read("evals/templates/results.csv")
    .split(/\r?\n/, 1)[0]!
    .split(",")
    .map((field) => field.trim().replace(/^"(.+)"$/, "$1"));
  expect(new Set(fields).size).toBe(fields.length);
  expect(fields).toEqual(
    expect.arrayContaining([
      "method",
      "store_ref",
      "case_id",
      "active_owner_s",
      "cost_idr",
      "trace_ref",
    ]),
  );
});
