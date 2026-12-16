import { exportRateCardsCsv } from "@/lib/admin/shipping";
import { requireStaff } from "@/lib/auth/session";

export async function GET() {
  await requireStaff();
  return new Response(await exportRateCardsCsv(), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="fabra-rate-cards-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
