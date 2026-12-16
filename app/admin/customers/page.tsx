import Link from "next/link";
import { field } from "@/components/admin/action-form";
import { PageTitle, Table } from "@/components/admin/table";
import { listCustomers } from "@/lib/admin/customers";
import { formatPhone } from "@/lib/phone";

export const metadata = { title: "Customers" };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const rows = await listCustomers(q);
  return (
    <section>
      <PageTitle>Customers</PageTitle>
      <form className="mb-4 flex gap-2" role="search">
        <input name="q" defaultValue={q} placeholder="Phone or name" aria-label="Search customers" className={field} />
        <button className="h-9 rounded-md bg-ink px-3 text-sm font-medium text-white">Search</button>
      </form>
      <Table>
        <thead>
          <tr>
            <th>Phone</th>
            <th>Name</th>
            <th>Role</th>
            <th>Orders</th>
            <th>WhatsApp</th>
            <th>Joined</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ user: u, orders }) => (
            <tr key={u.id} className={u.deletedAt ? "opacity-50" : undefined}>
              <td>
                <Link href={`/admin/customers/${u.id}`} className="font-medium underline">
                  {u.deletedAt ? "deleted account" : formatPhone(u.phone)}
                </Link>
              </td>
              <td>{u.name ?? ""}</td>
              <td>{u.role}</td>
              <td className="tabular-nums">{orders}</td>
              <td>{u.whatsappOptIn ? "on" : "off"}</td>
              <td>{u.createdAt.toLocaleDateString("en-GB")}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}
