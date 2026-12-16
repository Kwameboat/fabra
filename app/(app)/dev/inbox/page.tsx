import { desc } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui/card";
import { db, schema } from "@/lib/db";
import { devToolsEnabled } from "@/lib/env";
import { formatPhone } from "@/lib/phone";

export const metadata = { title: "Dev WhatsApp inbox", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Dev-only: shows WhatsApp messages the mock sender "sent" (OTP codes, order updates). */
export default async function DevInboxPage() {
  if (!devToolsEnabled()) notFound();
  const rows = await db.select().from(schema.notifications).orderBy(desc(schema.notifications.createdAt)).limit(50);
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Dev WhatsApp inbox</h1>
      <p className="text-sm text-muted-foreground">Mock mode: nothing is really sent. Newest first.</p>
      {rows.length === 0 ? <p>No messages yet.</p> : null}
      <ul className="space-y-3">
        {rows.map((n) => (
          <li key={n.id} data-phone={n.toPhone} data-template={n.template}>
            <Card className="space-y-1">
              <p className="text-xs text-muted-foreground">
                {formatPhone(n.toPhone)} · {n.template} · {n.status} · {n.createdAt.toLocaleString("en-GB")}
              </p>
              <p data-testid="inbox-body">{n.body ?? JSON.stringify(n.params)}</p>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}
