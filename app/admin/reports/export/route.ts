import { aiSpendReport, marginReport, parseRange } from "@/lib/admin/reports";
import { requireStaff } from "@/lib/auth/session";
import { toCsv } from "@/lib/csv";

const cedis = (m: number | null) => (m === null ? "" : (m / 100).toFixed(2));

/** CSV downloads for the reports page (staff only). */
export async function GET(request: Request) {
  await requireStaff();
  const sp = new URL(request.url).searchParams;
  const range = parseRange(sp.get("from") ?? undefined, sp.get("to") ?? undefined);
  let csv: string;
  if (sp.get("type") === "ai") {
    const rows = await aiSpendReport(range);
    csv = toCsv(["day", "feature", "model", "calls", "failures", "tokens_in", "tokens_out", "cost_usd"], rows.map((r) => [r.day, r.feature, r.model, r.calls, r.failures, r.tokensIn, r.tokensOut, r.costUsd.toFixed(6)]));
  } else {
    const rows = await marginReport(range);
    csv = toCsv(
      ["order", "status", "paid_at", "method", "received_ghs", "refunded_ghs", "goods_quoted_ghs", "goods_actual_ghs", "service_fee_ghs", "other_costs_quoted_ghs", "margin_ghs"],
      rows.map((r) => [r.order, r.status, r.paidAt.toISOString(), r.method, cedis(r.paidMinor), cedis(r.refundedMinor), cedis(r.quotedGoodsMinor), cedis(r.actualGoodsMinor), cedis(r.serviceFeeMinor), cedis(r.otherCostsMinor), cedis(r.marginMinor)]),
    );
  }
  const name = `fabra-${sp.get("type") === "ai" ? "ai-spend" : "margins"}-${range.fromText}-to-${range.toText}.csv`;
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
}
