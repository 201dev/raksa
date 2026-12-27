import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { parseXlsxBuffer } from "../../convex/ingestion/xlsxParser";
import { validateSourceUpload } from "../../convex/sources";

describe("XLSX parser dengan lokasi sel & penolakan PDF P0 (#39)", () => {
  it("mengekstrak multi-varian (SIM-8-G vs SIM-16-G) dengan locator Sheet!CellRange, membiarkan ongkir kosong sebagai null, dan tidak mengeksekusi formula", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Pricelist");
    ws.addRow(["SKU", "Produk", "Harga", "Ongkir", "RAM", "Office", "Garansi", "Warna"]);
    ws.addRow(["SIM-8-G", "Slim 3 8GB", 8_200_000, null, "8GB", "OHS permanen", "resmi", "abu-abu"]);
    ws.addRow(["SIM-16-G", "Slim 3 16GB", 9_200_000, "", "16GB", "OHS permanen", "resmi", "abu-abu"]);
    ws.addRow([
      "SIM-FORMULA",
      "Slim 3 Formula",
      { formula: 'HYPERLINK("http://evil.test","9100000")', result: 9_100_000 },
      50_000,
      "16GB",
      "trial",
      "resmi",
      "biru",
    ]);

    const buf = await wb.xlsx.writeBuffer();
    const rows = await parseXlsxBuffer(buf, "B.xlsx");

    expect(rows).toHaveLength(3);
    expect(rows[0]?.sku).toBe("SIM-8-G");
    expect(rows[1]?.sku).toBe("SIM-16-G");
    expect(rows[0]?.locator).toContain("B.xlsx#Pricelist!A2:");
    expect(rows[1]?.locator).toContain("B.xlsx#Pricelist!A3:");
    // Empty shipping stays null, NEVER 0
    expect(rows[0]?.costShipping).toBeNull();
    expect(rows[1]?.costShipping).toBeNull();
    expect(rows[2]?.costUnit).toBe(9_100_000);
    expect(rows[2]?.costShipping).toBe(50_000);
  });

  it("membedakan rupiah, kapasitas dan SKU kosong tanpa mengarang angka", async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet("Data");
    sheet.addRows([
      ["Produk", "Harga", "RAM", "SSD"],
      ["A", "9,2 jt", "8/512", "512 GB"],
      ["B", "Rp9.200.000,00", "16 GB"],
      ["C", "-500"],
      ["D", "12.34"],
    ]);
    const rows = await parseXlsxBuffer(await wb.xlsx.writeBuffer(), "contoh.xlsx");
    expect(rows.map((r) => r.costUnit)).toEqual([9200000, 9200000, null, null]);
    expect(rows[0]).toMatchObject({ ramGb: undefined, ssdGb: 512, sku: "" });
  });
  it("menolak unggahan PDF di P0 sebelum membuat klaim", () => {
    expect(() =>
      validateSourceUpload({
        kind: "PDF",
        fileName: "harga.pdf",
        mimeType: "application/pdf",
      }),
    ).toThrow("VALIDATION_ERROR");

    expect(() =>
      validateSourceUpload({
        kind: "XLSX",
        fileName: "palsu.pdf",
      }),
    ).toThrow("VALIDATION_ERROR");
  });
});
