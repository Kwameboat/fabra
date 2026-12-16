import Link from "next/link";
import { notFound } from "next/navigation";
import { RichText } from "@/components/chat/rich-text";
import { BRAND } from "@/lib/brand";
import { getPublishedArticle } from "@/lib/kb/public";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const a = await getPublishedArticle((await params).slug);
  return a ? { title: a.title, description: a.body.replace(/[#*[\]]/g, "").slice(0, 155) } : { title: "Guide not found" };
}

export default async function KbArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const a = await getPublishedArticle((await params).slug);
  if (!a) notFound();
  return (
    <article className="space-y-4">
      <Link href="/ask" className="text-sm underline">
        ← Ask {BRAND.assistantName}
      </Link>
      <h1 className="text-2xl font-bold">{a.title}</h1>
      <p className="text-xs text-muted-foreground">
        {a.lastReviewedAt ? `Last reviewed ${a.lastReviewedAt.toISOString().slice(0, 10)}.` : "Draft: not yet reviewed by our team. Figures marked [VERIFY] are not confirmed."} Rules and rates change; check the official sources below.
      </p>
      <div className="rounded-lg bg-white p-4 text-sm leading-relaxed">
        <RichText text={a.body} />
      </div>
      {a.sourceUrls.length ? (
        <div className="space-y-1 text-sm">
          <h2 className="font-bold">Official sources to check</h2>
          <ul className="list-disc pl-5">
            {a.sourceUrls.map((u) => (
              <li key={u}>
                <a href={u} className="break-all underline" target="_blank" rel="noopener noreferrer nofollow">
                  {u}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </article>
  );
}
