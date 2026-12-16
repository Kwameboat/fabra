import Link from "next/link";
import { PageTitle, Table } from "@/components/admin/table";
import { Card } from "@/components/ui/card";
import { aiSpendReport, marginReport, parseRange } from "@/lib/admin/reports";
import { formatMoney } from "@/lib/money";

export const metadata = { title: "Reports" };

const money = (m: number) => (m < 0 ? `−${formatMoney(-m)}` : formatMoney(m));

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const range = parseRange(sp.from, sp.to);
  const [margins, ai] = await Promise.all([marginReport(range), aiSpendReport(range)]);
  const sum = (f: (r: (typeof margins)[number]) => number) => margins.reduce((s, r) => s + f(r), 0);
  const aiTotal = ai.reduce((s, r) => s + r.costUsd, 0);
  const qs = `from=${range.fromText}&to=${range.toText}`;
  return (
    <section className="space-y-6">
      <PageTitle>Reports</PageTitle>
      <form className="flex flex-wrap items-end gap-2 text-sm" method="get">
        <label>
          From <input type="date" name="from" defaultValue={range.fromText} className="h-9 rounded-md border px-2" />
        </label>
        <label>
          To <input type="date" name="to" defaultValue={range.toText} className="h-9 rounded-md border px-2" />
        </label>
        <button type="submit" className="h-9 rounded-md bg-primary px-3 font-semibold">
          Show
        </button>
      </form>

      <div className="grid gap-3 sm:grid-cols-4">
        {[
          ["Paid orders", String(margins.length)],
          ["Received", money(sum((r) => r.paidMinor))],
          ["Refunded", money(sum((r) => r.refundedMinor))],
          ["Estimated margin", money(sum((r) => r.marginMinor))],
        ].map(([label, value]) => (
          <Card key={label} className="space-y-1">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-xl font-bold">{value}</p>
          </Card>
        ))}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Margin per order</h2>
          <Link href={`/admin/reports/export?type=margin&${qs}`} className="text-sm underline" prefetch={false}>
            Download CSV
          </Link>
        </div>
        <p className="text-xs text-muted-foreground">Goods at actual purchase cost when recorded (else as quoted); freight, duty, China and Ghana delivery and payment fees as quoted.</p>
        <Table>
          <thead>
            <tr>
              <th>Order</th>
              <th>Status</th>
              <th className="text-right">Received</th>
              <th className="text-right">Refunded</th>
              <th className="text-right">Goods quoted</th>
              <th className="text-right">Goods actual</th>
              <th className="text-right">Service fee</th>
              <th className="text-right">Margin</th>
            </tr>
          </thead>
          <tbody>
            {margins.map((r) => (
              <tr key={r.orderId}>
                <td>
                  <Link href={`/admin/orders/${r.orderId}`} className="underline">
                    {r.order}
                  </Link>
                </td>
                <td>{r.status}</td>
                <td className="text-right tabular-nums">{money(r.paidMinor)}</td>
                <td className="text-right tabular-nums">{r.refundedMinor ? money(r.refundedMinor) : ""}</td>
                <td className="text-right tabular-nums">{money(r.quotedGoodsMinor)}</td>
                <td className="text-right tabular-nums">{r.actualGoodsMinor === null ? "not bought" : money(r.actualGoodsMinor)}</td>
                <td className="text-right tabular-nums">{money(r.serviceFeeMinor)}</td>
                <td className={`text-right font-medium tabular-nums ${r.marginMinor < 0 ? "text-destructive" : ""}`}>{money(r.marginMinor)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">AI spend: ${aiTotal.toFixed(2)}</h2>
          <Link href={`/admin/reports/export?type=ai&${qs}`} className="text-sm underline" prefetch={false}>
            Download CSV
          </Link>
        </div>
        <Table>
          <thead>
            <tr>
              <th>Day</th>
              <th>Feature</th>
              <th>Model</th>
              <th className="text-right">Calls</th>
              <th className="text-right">Failed</th>
              <th className="text-right">Tokens in/out</th>
              <th className="text-right">Cost (USD)</th>
            </tr>
          </thead>
          <tbody>
            {ai.map((r) => (
              <tr key={`${r.day}${r.feature}${r.model}`}>
                <td>{r.day}</td>
                <td>{r.feature}</td>
                <td>{r.model}</td>
                <td className="text-right">{r.calls}</td>
                <td className="text-right">{r.failures || ""}</td>
                <td className="text-right tabular-nums">
                  {r.tokensIn.toLocaleString()} / {r.tokensOut.toLocaleString()}
                </td>
                <td className="text-right tabular-nums">${r.costUsd.toFixed(4)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </section>
  );
}
