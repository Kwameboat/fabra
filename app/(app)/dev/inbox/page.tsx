import { desc } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { db, schema } from "@/lib/db";
import { devToolsEnabled } from "@/lib/env";
import { formatPhone } from "@/lib/phone";
import { simulateInbound } from "./actions";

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
      <Card>
        <form action={simulateInbound} className="space-y-2" aria-label="Message FaBraH on WhatsApp">
          <p className="text-sm font-semibold">Write to FaBraH on WhatsApp (as a customer)</p>
          <Input name="phone" defaultValue="+233241234567" aria-label="From number" required />
          <Input name="text" placeholder="Paste a product link or ask a question" aria-label="Message" required />
          <Button type="submit" size="sm">Send</Button>
        </form>
      </Card>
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
