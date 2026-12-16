import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { BRAND } from "@/lib/brand";

export interface ReceiptData {
  orderNumber: string;
  reference: string;
  kind: "initial" | "balance" | string;
  paidAt: Date;
  channel: string | null;
  customer: { name: string | null; phone: string };
  /** Itemised lines (initial payment) or a single balance line. */
  lines: Array<{ label: string; amountMinor: number }>;
  totalMinor: number;
  delivery: string;
}

/** "GHS 1,234.50". The standard PDF fonts can't draw the cedi sign, so receipts spell out GHS. */
export function receiptMoney(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / 100).toLocaleString("en-US");
  return `${sign}GHS ${whole}.${String(abs % 100).padStart(2, "0")}`;
}

/** Keeps text drawable with the WinAnsi standard fonts (product titles can contain Chinese). */
export function pdfSafe(text: string): string {
  return text
    .replace(/GH₵\s?/g, "GHS ")
    .replace(/₵\s?/g, "GHS ")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E -ÿ–—•…]/g, "?")
    .replace(/\?{2,}/g, "?")
    .trim();
}

function fit(text: string, font: PDFFont, size: number, width: number): string {
  let t = pdfSafe(text);
  while (t.length > 1 && font.widthOfTextAtSize(t, size) > width) t = `${t.slice(0, -2)}…`;
  return t;
}

/** Builds the PDF receipt for one payment. Pure: no database access (tested directly). */
export async function buildReceiptPdf(r: ReceiptData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${BRAND.name} receipt ${r.reference}`);
  pdf.setAuthor(BRAND.name);
  pdf.setCreationDate(r.paidAt);
  const page: PDFPage = pdf.addPage([595.28, 841.89]); // A4
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.086, 0.086, 0.086);
  const grey = rgb(0.4, 0.4, 0.4);
  const gold = rgb(0.914, 0.659, 0);
  const left = 56;
  const right = 595.28 - 56;
  let y = 780;

  page.drawRectangle({ x: 0, y: 815, width: 595.28, height: 27, color: gold });
  page.drawText(BRAND.name, { x: left, y, size: 26, font: bold, color: ink });
  page.drawText("Payment receipt", { x: right - bold.widthOfTextAtSize("Payment receipt", 14), y: y + 6, size: 14, font: bold, color: ink });
  y -= 18;
  page.drawText(pdfSafe(BRAND.tagline), { x: left, y, size: 10, font, color: grey });

  y -= 40;
  const meta: Array<[string, string]> = [
    ["Order", r.orderNumber],
    ["Payment reference", r.reference],
    ["Payment", r.kind === "balance" ? "Balance payment" : "Order payment"],
    ["Paid on", r.paidAt.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Accra" })],
    ["Paid with", r.channel ? r.channel.replace(/_/g, " ") : "Paystack"],
    ["Customer", [r.customer.name, r.customer.phone].filter(Boolean).join(", ")],
    ["Delivery", r.delivery],
  ];
  for (const [k, v] of meta) {
    page.drawText(k, { x: left, y, size: 10, font, color: grey });
    page.drawText(fit(v, font, 10, right - left - 140), { x: left + 140, y, size: 10, font, color: ink });
    y -= 16;
  }

  y -= 18;
  page.drawText("Item", { x: left, y, size: 10, font: bold, color: ink });
  page.drawText("Amount", { x: right - bold.widthOfTextAtSize("Amount", 10), y, size: 10, font: bold, color: ink });
  y -= 8;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.8, color: grey });
  y -= 16;
  for (const line of r.lines) {
    if (y < 120) break;
    const amount = receiptMoney(line.amountMinor);
    page.drawText(fit(line.label, font, 10, right - left - 120), { x: left, y, size: 10, font, color: ink });
    page.drawText(amount, { x: right - font.widthOfTextAtSize(amount, 10), y, size: 10, font, color: ink });
    y -= 16;
  }
  y -= 2;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.8, color: grey });
  y -= 20;
  const total = receiptMoney(r.totalMinor);
  page.drawText("Total paid", { x: left, y, size: 12, font: bold, color: ink });
  page.drawText(total, { x: right - bold.widthOfTextAtSize(total, 12), y, size: 12, font: bold, color: ink });

  page.drawText(pdfSafe(`Thank you for shopping with ${BRAND.name}. Keep this receipt for your records.`), { x: left, y: 72, size: 9, font, color: grey });
  page.drawText("Amounts are in Ghana cedis (GHS). Estimated lines may change when your items are weighed.", { x: left, y: 58, size: 9, font, color: grey });
  return pdf.save();
}
