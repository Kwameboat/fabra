import Link from "next/link";
import { field } from "@/components/admin/action-form";
import { PageTitle, Table } from "@/components/admin/table";
import { Button } from "@/components/ui/button";
import { listBatches } from "@/lib/admin/shipments";
import { createBatchAction } from "../actions";

export const metadata = { title: "Batches" };

export default async function BatchesPage() {
  const batches = await listBatches();
  return (
    <section>
      <PageTitle>Shipment batches</PageTitle>
      <form action={createBatchAction} className="mb-4 flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">
          Method
          <select name="method" className={field}>
            <option value="air">Air</option>
            <option value="sea">Sea</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Forwarder (optional)
          <input name="carrier" className={field} />
        </label>
        <Button type="submit" size="sm">
          New batch
        </Button>
      </form>
      <Table>
        <thead>
          <tr>
            <th>Batch</th>
            <th>Method</th>
            <th>Status</th>
            <th>Orders</th>
            <th>Forwarder</th>
            <th>Departed</th>
            <th>Arrived</th>
          </tr>
        </thead>
        <tbody>
          {batches.length === 0 ? (
            <tr>
              <td colSpan={7} className="text-muted-foreground">
                No batches yet.
              </td>
            </tr>
          ) : null}
          {batches.map(({ shipment: s, orders }) => (
            <tr key={s.id}>
              <td>
                <Link href={`/admin/batches/${s.id}`} className="font-medium underline">
                  {s.batchCode}
                </Link>
              </td>
              <td>{s.method}</td>
              <td>{s.status}</td>
              <td className="tabular-nums">{orders}</td>
              <td>{s.carrier ?? ""}</td>
              <td>{s.departedAt?.toLocaleDateString("en-GB") ?? ""}</td>
              <td>{s.arrivedAt?.toLocaleDateString("en-GB") ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}
