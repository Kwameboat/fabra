import Link from "next/link";
import { BookOpen, ChevronRight } from "lucide-react";
import { ChatPanel } from "@/components/chat/chat-panel";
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
  const guides = articles.length ? (
    <section aria-labelledby="guides-heading" className="space-y-2">
      <h2 id="guides-heading" className="px-1 text-sm font-bold text-muted-foreground">
        Guides
      </h2>
      <ul className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/80 bg-white shadow-soft">
        {articles.map((a) => (
          <li key={a.slug}>
            <Link href={`/ask/kb/${a.slug}`} className="flex min-h-12 items-center gap-3 px-4 py-2.5 text-sm hover:bg-paper">
              <BookOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="flex-1">{a.title}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      <p className="px-1 text-xs text-muted-foreground">General information, not legal, tax or financial advice. Rules and rates change.</p>
    </section>
  ) : null;

  return (
    <div className="-mt-5">
      <ChatPanel
        variant="page"
        channel="web"
        assistantName={BRAND.assistantName}
        suggestions={SUGGESTED}
        autoSend={q?.slice(0, 500) ?? null}
        emptyExtra={guides}
        title={
          <h1 className="truncate text-base font-bold">
            <span className="sr-only">Ask </span>
            {BRAND.assistantName}
          </h1>
        }
      />
    </div>
  );
}
