import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CSV_HEADERS } from "../../evals/metrics";

describe("validasi hasil benchmark live A/B/C (#72)", () => {
  it("benchmark-abc-live.csv memiliki 36 kolom valid sesuai template dan 24 baris percobaan aktual", () => {
    const csvPath = resolve(process.cwd(), "evals/results/benchmark-abc-live.csv");
    const lines = readFileSync(csvPath, "utf8").trim().split(/\r?\n/);

    expect(lines[0]).toBe(CSV_HEADERS.join(","));
    expect(lines.length).toBe(25); // 1 header + 24 runs (8 cases x 3 methods)

    for (let i = 1; i < lines.length; i += 1) {
      const cols = lines[i]!.split(",");
      expect(cols).toHaveLength(CSV_HEADERS.length);
      expect(cols[0]).toMatch(/^store-(alpha|beta)$/);
      expect(cols[35]).toMatch(/^trace:[ABC]:EVAL-/);
    }
  });
});
