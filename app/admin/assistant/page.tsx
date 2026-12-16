import Link from "next/link";
import { PageTitle, Table } from "@/components/admin/table";
import { Card } from "@/components/ui/card";
import { assistantStats, listConversations, lowRatedAnswers } from "@/lib/admin/assistant";
import { articlesDueForReview } from "@/lib/kb/service";
import { formatPhone } from "@/lib/phone";

export const metadata = { title: "Assistant" };

const when = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Africa/Accra", dateStyle: "short", timeStyle: "short" });

export default async function AssistantAdminPage({ searchParams }: { searchParams: Promise<{ low?: string }> }) {
  const { low } = await searchParams;
  const [stats, conversations, lowRated, due] = await Promise.all([assistantStats(), listConversations({ lowRated: low === "1" }), lowRatedAnswers(10), articlesDueForReview()]);
  const tiles = [
    { label: "Conversations today", value: String(stats.conversationsToday) },
    { label: "Thumbs down (7 days)", value: String(stats.thumbsDown7d), href: "/admin/assistant?low=1" },
    { label: "Open knowledge gaps", value: String(stats.openGaps), href: "/admin/assistant/gaps" },
    { label: "Open tickets", value: String(stats.openTickets), href: "/admin/tickets" },
    { label: "AI spend today", value: `$${stats.spendTodayUsd.toFixed(2)}` },
  ];
  return (
    <section className="space-y-6">
      <PageTitle
        aside={
          <div className="flex gap-3 text-sm">
            <Link href="/admin/assistant/articles" className="underline">
              Knowledge base
            </Link>
            <Link href="/admin/assistant/gaps" className="underline">
              Knowledge gaps
            </Link>
          </div>
        }
      >
        Assistant
      </PageTitle>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {tiles.map((t) => (
          <Card key={t.label} className="space-y-1">
            <p className="text-xs text-muted-foreground">{t.label}</p>
            <p className="text-2xl font-bold">{t.href ? <Link href={t.href}>{t.value}</Link> : t.value}</p>
          </Card>
        ))}
      </div>

      {due.length ? (
        <Card className="space-y-2">
          <h2 className="font-bold">Articles past their review date</h2>
          <ul className="list-disc pl-5 text-sm">
            {due.map((a) => (
              <li key={a.id}>
                <Link href={`/admin/assistant/articles/${a.id}`} className="underline">
                  {a.title}
                </Link>{" "}
                (review by {a.reviewBy})
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {lowRated.length ? (
        <div className="space-y-2">
          <h2 className="text-lg font-bold">Recent low-rated answers</h2>
          <Table>
            <thead>
              <tr>
                <th>Question</th>
                <th>Answer</th>
                <th>Comment</th>
              </tr>
            </thead>
            <tbody>
              {lowRated.map((r) => (
                <tr key={r.feedback.id}>
                  <td className="max-w-64">
                    <Link href={`/admin/assistant/conversations/${r.answer.conversationId}`} className="underline">
                      {r.question.slice(0, 120) || "(photo)"}
                    </Link>
                  </td>
                  <td className="max-w-96 text-muted-foreground">{(r.answer.content ?? "").slice(0, 200)}</td>
                  <td>{r.feedback.comment ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      ) : null}

      <div className="space-y-2">
        <h2 className="text-lg font-bold">{low === "1" ? "Conversations with a thumbs down" : "Latest conversations"}</h2>
        <Table>
          <thead>
            <tr>
              <th>Started with</th>
              <th>Customer</th>
              <th>Messages</th>
              <th>👎</th>
              <th>Cost</th>
              <th>Last message</th>
            </tr>
          </thead>
          <tbody>
            {conversations.map(({ c, phone, messages, downs }) => (
              <tr key={c.id}>
                <td>
                  <Link href={`/admin/assistant/conversations/${c.id}`} className="underline">
                    {c.title ?? "Conversation"}
                  </Link>
                </td>
                <td>{phone ? formatPhone(phone) : c.contactPhone ? `Guest · ${formatPhone(c.contactPhone)}` : "Guest"}</td>
                <td>{messages}</td>
                <td>{downs || ""}</td>
                <td>${(c.costUsdMicro / 1_000_000).toFixed(4)}</td>
                <td>{when(c.lastMessageAt)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </section>
  );
}
