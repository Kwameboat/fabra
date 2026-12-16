import Link from "next/link";
import { ChatPanel } from "@/components/chat/chat-panel";
import { Card } from "@/components/ui/card";
import { BRAND } from "@/lib/brand";
import { listPublishedArticles } from "@/lib/kb/public";

export const metadata = {
  title: `Ask ${BRAND.assistantName}: shipping, customs and buying from China`,
  description: "Free answers about shipping to Ghana, customs and duty, buying from 1688 and Taobao, paying suppliers and selling online in Ghana, with sources.",
};
export const dynamic = "force-dynamic";

const SUGGESTED = [
  "How much duty will I pay on a phone from China?",
  "How do I pay a 1688 supplier?",
  "Air or sea for 50 kg?",
  "What is volumetric weight?",
  "Which items can't I ship to Ghana?",
  "How do I register a small business?",
];

export default async function AskPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const articles = await listPublishedArticles();
  return (
    <section className="space-y-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">Ask {BRAND.assistantName}</h1>
        <p className="text-muted-foreground">Shipping, customs and duty, buying from China, paying suppliers, and selling in Ghana. Answers come with sources.</p>
      </div>
      <Card className="flex h-[70vh] min-h-[28rem] flex-col p-0">
        <ChatPanel assistantName={BRAND.assistantName} suggestions={SUGGESTED} autoSend={q?.slice(0, 500) ?? null} channel="web" className="flex-1" />
      </Card>
      <p className="text-xs text-muted-foreground">
        General information, not legal, tax or financial advice. Rules and rates change: check the official source for anything important.
      </p>
      {articles.length ? (
        <div className="space-y-2">
          <h2 className="text-lg font-bold">Guides</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {articles.map((a) => (
              <li key={a.slug}>
                <Link href={`/ask/kb/${a.slug}`} className="block rounded-md border bg-white p-3 text-sm hover:border-ink">
                  {a.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
