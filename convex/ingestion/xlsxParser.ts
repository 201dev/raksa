import ExcelJS from "exceljs";

export const MAX_XLSX_SHEETS = 5;
export const MAX_XLSX_ROWS_PER_SHEET = 500;

export interface ParsedXlsxRow {
  locator: string;
  sheetName: string;
  rowNumber: number;
  sku: string;
  productName: string;
  condition: string;
  costUnit: number | null;
  costShipping: number | null;
  costLicense: number | null;
  costOther: number | null;
  ramGb?: number;
  officeLicense?: string;
  warrantyType?: string;
  color?: string;
  claims: Array<{
    locator: string;
    field: string;
    value: string;
  }>;
}

function safePrimitiveText(value: ExcelJS.CellValue): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === "object") {
    // Never execute formulas or follow hyperlinks; only read static text or cached primitive result.
    if ("formula" in value && "result" in value) {
      const res = value.result;
      if (typeof res === "number" && Number.isFinite(res)) return String(res);
      if (typeof res === "string" && res.trim()) return res.trim();
      return null;
    }
    if ("text" in value && typeof value.text === "string") {
      return value.text.trim() || null;
    }
    if ("richText" in value && Array.isArray(value.richText)) {
      const joined = value.richText.map((part) => part.text).join("").trim();
      return joined || null;
    }
  }
  return null;
}

function parseRupiahOrNull(raw: string | null): number | null {
  if (raw === null) return null;
  const digits = raw.replace(/[^0-9]/g, "");
  if (!digits) return null;
  const num = Number.parseInt(digits, 10);
  return Number.isSafeInteger(num) && num >= 0 ? num : null;
}

function colLetter(colIndex: number): string {
  let n = colIndex;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters || "A";
}

export async function parseXlsxBuffer(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string,
): Promise<ParsedXlsxRow[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as ArrayBuffer);

  if (workbook.worksheets.length > MAX_XLSX_SHEETS) {
    throw new Error(`Jumlah sheet melebihi batas maksimum (${MAX_XLSX_SHEETS}).`);
  }

  const results: ParsedXlsxRow[] = [];

  for (const sheet of workbook.worksheets) {
    if (sheet.rowCount > MAX_XLSX_ROWS_PER_SHEET + 1) {
      throw new Error(
        `Sheet '${sheet.name}' melebihi batas maksimum ${MAX_XLSX_ROWS_PER_SHEET} baris.`,
      );
    }

    const headerRow = sheet.getRow(1);
    const headers = new Map<string, number>();
    headerRow.eachCell((cell, colNumber) => {
      const text = safePrimitiveText(cell.value)?.toLowerCase();
      if (text) headers.set(text, colNumber);
    });

    const colOf = (...aliases: string[]) => {
      for (const alias of aliases) {
        const idx = headers.get(alias);
        if (idx !== undefined) return idx;
      }
      return undefined;
    };

    const skuCol = colOf("sku", "kode", "kode_sku", "code");
    const nameCol = colOf("produk", "product", "nama", "model", "product_name");
    const unitCol = colOf("harga", "harga_unit", "price", "unit", "cost_unit");
    const shipCol = colOf("ongkir", "shipping", "cost_shipping");
    const licCol = colOf("biaya_lisensi", "license_cost", "cost_license");
    const otherCol = colOf("biaya_lain", "other_cost", "cost_other");
    const ramCol = colOf("ram", "ram_gb");
    const officeCol = colOf("office", "lisensi", "office_license");
    const warrantyCol = colOf("garansi", "warranty", "warranty_type");
    const colorCol = colOf("warna", "color");
    const condCol = colOf("kondisi", "condition");

    if (!skuCol && !nameCol) continue;

    for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
      const row = sheet.getRow(rowNumber);
      const readCell = (col?: number) =>
        col ? safePrimitiveText(row.getCell(col).value) : null;

      const sku = readCell(skuCol);
      const productName = readCell(nameCol);
      if (!sku && !productName) continue;

      const effectiveSku = sku ?? `ROW-${rowNumber}`;
      const effectiveName = productName ?? effectiveSku;
      const cellLoc = (col?: number) =>
        col ? `${fileName}#${sheet.name}!${colLetter(col)}${rowNumber}` : `${fileName}#${sheet.name}!R${rowNumber}`;

      const costUnit = parseRupiahOrNull(readCell(unitCol));
      const costShipping = parseRupiahOrNull(readCell(shipCol));
      const costLicense = parseRupiahOrNull(readCell(licCol));
      const costOther = parseRupiahOrNull(readCell(otherCol));
      const ramRaw = readCell(ramCol);
      const ramParsed = ramRaw ? Number.parseInt(ramRaw.replace(/[^0-9]/g, ""), 10) : NaN;
      const ramGb = Number.isFinite(ramParsed) && ramParsed > 0 ? ramParsed : undefined;
      const officeLicense = readCell(officeCol) ?? undefined;
      const warrantyType = readCell(warrantyCol) ?? undefined;
      const color = readCell(colorCol) ?? undefined;
      const condition = readCell(condCol) ?? "NEW";

      const claims: ParsedXlsxRow["claims"] = [];
      if (costUnit !== null) claims.push({ locator: cellLoc(unitCol), field: "cost_unit", value: String(costUnit) });
      if (costShipping !== null) claims.push({ locator: cellLoc(shipCol), field: "cost_shipping", value: String(costShipping) });
      if (costLicense !== null) claims.push({ locator: cellLoc(licCol), field: "cost_license", value: String(costLicense) });
      if (officeLicense) claims.push({ locator: cellLoc(officeCol), field: "office_license", value: officeLicense });
      if (warrantyType) claims.push({ locator: cellLoc(warrantyCol), field: "warranty_type", value: warrantyType });
      if (color) claims.push({ locator: cellLoc(colorCol), field: "color", value: color });
      if (ramGb !== undefined) claims.push({ locator: cellLoc(ramCol), field: "ram_gb", value: String(ramGb) });

      results.push({
        locator: `${fileName}#${sheet.name}!A${rowNumber}:${colLetter(Math.max(headerRow.cellCount, 1))}${rowNumber}`,
        sheetName: sheet.name,
        rowNumber,
        sku: effectiveSku,
        productName: effectiveName,
        condition,
        costUnit,
        costShipping,
        costLicense,
        costOther,
        ramGb,
        officeLicense,
        warrantyType,
        color,
        claims,
      });
    }
  }

  return results;
}
