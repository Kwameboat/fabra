import Link from "next/link";
import { notFound } from "next/navigation";
import { PageTitle } from "@/components/admin/table";
import { Card } from "@/components/ui/card";
import { getConversation } from "@/lib/admin/assistant";
import { formatPhone } from "@/lib/phone";

export const metadata = { title: "Conversation" };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const data = await getConversation(id);
  if (!data) notFound();
  const { c, phone, messages, tickets } = data;
  return (
    <section className="space-y-4">
      <PageTitle aside={<Link href="/admin/assistant" className="text-sm underline">All conversations</Link>}>{c.title ?? "Conversation"}</PageTitle>
      <p className="text-sm text-muted-foreground">
        {phone ? formatPhone(phone) : c.contactPhone ? `Guest, WhatsApp ${formatPhone(c.contactPhone)}` : "Guest"} · {c.channel} · {c.tokensIn + c.tokensOut} tokens · ${(c.costUsdMicro / 1_000_000).toFixed(4)}
        {tickets.length ? ` · ${tickets.length} ticket(s)` : ""}
      </p>
      <ol className="space-y-2">
        {messages.map(({ m, rating, comment }) => (
          <li key={m.id}>
            <Card className={m.role === "user" ? "bg-ink text-white" : m.role === "tool" ? "bg-secondary text-xs" : ""}>
              <p className="mb-1 text-xs font-semibold uppercase opacity-70">
                {m.role === "tool" ? `tool result · ${m.toolName}` : m.role}
                {m.createdAt ? ` · ${m.createdAt.toLocaleTimeString("en-GB", { timeZone: "Africa/Accra" })}` : ""}
                {rating ? ` · ${rating === 1 ? "👍" : "👎"}` : ""}
              </p>
              {m.imagePath ? <p className="text-xs">📷 {m.imagePath}</p> : null}
              {m.toolCalls ? (
                <pre className="whitespace-pre-wrap break-all text-xs">{(m.toolCalls as Array<{ name: string; arguments: string }>).map((t) => `→ ${t.name}(${t.arguments})`).join("\n")}</pre>
              ) : null}
              {m.content ? <p className={m.role === "tool" ? "whitespace-pre-wrap break-all font-mono" : "whitespace-pre-wrap text-sm"}>{m.role === "tool" ? m.content.slice(0, 1500) : m.content}</p> : null}
              {comment ? <p className="mt-1 text-xs text-destructive">Customer comment: {comment}</p> : null}
            </Card>
          </li>
        ))}
      </ol>
    </section>
  );
}
