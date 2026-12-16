import { PageTitle, Table } from "@/components/admin/table";
import { listAudit } from "@/lib/admin/config";
import { formatPhone } from "@/lib/phone";

export const metadata = { title: "Audit log" };

export default async function AuditPage() {
  const rows = await listAudit();
  return (
    <section>
      <PageTitle>Config audit log</PageTitle>
      <Table>
        <thead>
          <tr>
            <th>When</th>
            <th>Who</th>
            <th>What</th>
            <th>Before</th>
            <th>After</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ log, phone }) => (
            <tr key={log.id} className="align-top">
              <td className="whitespace-nowrap">{log.createdAt.toLocaleString("en-GB", { timeZone: "Africa/Accra" })}</td>
              <td className="whitespace-nowrap">{phone ? formatPhone(phone) : ""}</td>
              <td className="font-mono text-xs">
                {log.tableName} · {log.recordKey}
              </td>
              <td className="max-w-xs break-all font-mono text-xs">{log.oldValue === null ? "" : JSON.stringify(log.oldValue)}</td>
              <td className="max-w-xs break-all font-mono text-xs">{JSON.stringify(log.newValue)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}
