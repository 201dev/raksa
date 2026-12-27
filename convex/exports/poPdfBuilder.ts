import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export interface PoSnapshotData {
  storeName: string;
  poNumber: string;
  orderDisplayNumber: string;
  revisionVersion: number;
  replacesPoNumber?: string | null;
  dealerName: string;
  dealerCode: string;
  sku: string;
  productName: string;
  color: string;
  ramGb: number;
  condition?: string;
  ssdGb?: number;
  officeLicense: string;
  warrantyType: string;
  costUnit: number | null;
  costShipping: number | null;
  costLicense: number | null;
  costOther: number | null;
  totalCost: number | null;
  holdRef?: string | null;
  issuedAt: number;
}

function formatIdr(value: number | null): string {
  if (value === null) return "-";
  return `Rp${new Intl.NumberFormat("id-ID").format(value)}`;
}

function formatWib(epochMs: number): string {
  return (
    new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(epochMs)) + " WIB"
  );
}

export async function buildPoPdfBytes(snapshot: PoSnapshotData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Purchase Order ${snapshot.poNumber}`);
  pdf.setAuthor(snapshot.storeName);

  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  let y = 790;
  const drawLine = (text: string, isBold = false, size = 11, color = rgb(0.1, 0.1, 0.1)) => {
    page.drawText(text, { x: 48, y, size, font: isBold ? bold : font, color });
    y -= size + 8;
  };

  drawLine(snapshot.storeName.toUpperCase(), true, 16, rgb(0.14, 0.42, 0.32));
  drawLine(`PURCHASE ORDER INTERNAL: ${snapshot.poNumber}`, true, 13);
  drawLine(`Tanggal terbit: ${formatWib(snapshot.issuedAt)}`);
  drawLine(
    `Pesanan: ${snapshot.orderDisplayNumber} (Revisi v${snapshot.revisionVersion})${
      snapshot.replacesPoNumber ? ` | Menggantikan: ${snapshot.replacesPoNumber}` : ""
    }`,
  );
  y -= 10;

  drawLine("INFORMASI DEALER & UNIT", true, 12);
  drawLine(`Dealer: ${snapshot.dealerName} (${snapshot.dealerCode})`);
  drawLine(`SKU: ${snapshot.sku} — ${snapshot.productName}`);
  drawLine(
    `Spesifikasi: RAM ${snapshot.ramGb} GB | Office: ${snapshot.officeLicense} | Garansi: ${snapshot.warrantyType} | Warna: ${snapshot.color}`,
  );
  if (snapshot.condition || snapshot.ssdGb)
    drawLine(
      [
        snapshot.condition && "Kondisi: " + snapshot.condition,
        snapshot.ssdGb && "SSD: " + snapshot.ssdGb + " GB",
      ]
        .filter(Boolean)
        .join(" | "),
    );
  if (snapshot.holdRef) {
    drawLine(`Referensi Hold: ${snapshot.holdRef}`);
  }
  y -= 10;

  drawLine("RINCIAN BIAYA PENGADAAN (HPP)", true, 12);
  drawLine(`Harga Unit: ${formatIdr(snapshot.costUnit)}`);
  drawLine(`Ongkos Kirim: ${formatIdr(snapshot.costShipping)}`);
  drawLine(`Lisensi Tambahan: ${formatIdr(snapshot.costLicense)}`);
  drawLine(`Biaya Lain: ${formatIdr(snapshot.costOther)}`);
  drawLine(`TOTAL HPP: ${formatIdr(snapshot.totalCost)}`, true, 12, rgb(0.14, 0.42, 0.32));
  y -= 16;

  drawLine(
    "Dokumen PO internal milik toko. Siap dibagikan secara manual oleh pemilik kepada dealer.",
    false,
    9,
    rgb(0.4, 0.4, 0.4),
  );

  return pdf.save();
}
