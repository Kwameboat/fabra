import { getCurrentUser } from "@/lib/auth/session";
import { buildReceiptPdf } from "@/lib/receipts/pdf";
import { verifyReceiptSignature } from "@/lib/receipts/link";
import { loadReceipt } from "@/lib/receipts/service";

/**
 * PDF receipt for a successful payment. Opens with the signed link sent on WhatsApp, or for the
 * signed-in owner and staff. Anything else gets a 404 so references can't be probed.
 */
export async function GET(request: Request, ctx: { params: Promise<{ reference: string }> }) {
  const { reference } = await ctx.params;
  const sig = new URL(request.url).searchParams.get("sig");
  const receipt = await loadReceipt(reference);
  if (!receipt) return new Response("Not found", { status: 404 });
  if (!verifyReceiptSignature(reference, sig)) {
    const user = await getCurrentUser();
    const allowed = user && (user.id === receipt.userId || user.role === "staff" || user.role === "admin");
    if (!allowed) return new Response("Not found", { status: 404 });
  }
  const pdf = await buildReceiptPdf(receipt.data);
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="fabra-receipt-${reference.replace(/[^A-Za-z0-9-]/g, "")}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
