"use node";

import { internalAction } from "../_generated/server";
import { v } from "convex/values";
import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts } from "pdf-lib";
import "pdfjs-dist/legacy/build/pdf.worker.mjs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export const run = internalAction({
  args: {},
  returns: v.object({
    xlsxCellA1: v.string(),
    pdfPage1Text: v.string(),
  }),
  handler: async () => {
    const outBook = new ExcelJS.Workbook();
    outBook.addWorksheet("Harga").getCell("A1").value = "RAKSA-XLSX-OK";
    const xlsxBuffer = await outBook.xlsx.writeBuffer();

    const inBook = new ExcelJS.Workbook();
    await inBook.xlsx.load(xlsxBuffer);
    const xlsxCellA1 = String(inBook.getWorksheet("Harga")?.getCell("A1").value ?? "");

    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    pdf.addPage([200, 100]).drawText("RAKSA-PDF-OK", { x: 10, y: 50, size: 12, font });
    const pdfBytes = await pdf.save();

    const loadingTask = getDocument({ data: new Uint8Array(pdfBytes), useSystemFonts: true });
    const doc = await loadingTask.promise;
    const content = await (await doc.getPage(1)).getTextContent();
    const pdfPage1Text = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join("")
      .trim();
    await loadingTask.destroy();

    return { xlsxCellA1, pdfPage1Text };
  },
});
