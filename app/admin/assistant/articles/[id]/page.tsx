import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, field } from "@/components/admin/action-form";
import { PageTitle } from "@/components/admin/table";
import { CATEGORIES, getArticle } from "@/lib/admin/assistant";
import { saveArticleAction } from "../../actions";

export const metadata = { title: "Article" };

export default async function ArticleEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const isNew = id === "new";
  if (!isNew && !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const a = isNew ? null : await getArticle(id);
  if (!isNew && !a) notFound();
  return (
    <section className="max-w-3xl space-y-4">
      <PageTitle aside={<Link href="/admin/assistant/articles" className="text-sm underline">All articles</Link>}>{a ? a.title : "New article"}</PageTitle>
      {a ? (
        <p className="text-sm text-muted-foreground">
          {a.needsReview ? "Needs review." : `Last reviewed ${a.lastReviewedAt?.toISOString().slice(0, 10)}.`} {a.status === "published" ? <Link href={`/ask/kb/${a.slug}`} className="underline">View public page</Link> : "Draft: not public and not used by the assistant."}
        </p>
      ) : null}
      <ActionForm action={saveArticleAction} submit="Save">
        {a ? <input type="hidden" name="id" value={a.id} /> : null}
        <label className="block text-sm font-medium">
          Title
          <input name="title" defaultValue={a?.title} required className={`${field} mt-1 w-full`} />
        </label>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="block text-sm font-medium">
            Slug
            <input name="slug" defaultValue={a?.slug} required pattern="[a-z0-9-]{3,120}" className={`${field} mt-1 w-full`} />
          </label>
          <label className="block text-sm font-medium">
            Category
            <select name="category" defaultValue={a?.category ?? "shipping"} className={`${field} mt-1 w-full`}>
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium">
            Status
            <select name="status" defaultValue={a?.status ?? "draft"} className={`${field} mt-1 w-full`}>
              <option value="draft">draft</option>
              <option value="published">published</option>
            </select>
          </label>
        </div>
        <label className="block text-sm font-medium">
          Body (markdown)
          <textarea name="body" defaultValue={a?.body} required rows={22} className="mt-1 w-full rounded-xl border border-input bg-white p-2 font-mono text-sm" />
        </label>
        <label className="block text-sm font-medium">
          Tags (comma-separated)
          <input name="tags" defaultValue={a?.tags.join(", ")} className={`${field} mt-1 w-full`} />
        </label>
        <label className="block text-sm font-medium">
          Official sources (one link per line)
          <textarea name="sourceUrls" defaultValue={a?.sourceUrls.join("\n")} rows={3} className="mt-1 w-full rounded-xl border border-input bg-white p-2 text-sm" />
        </label>
        <div className="flex flex-wrap items-center gap-4">
          <label className="text-sm font-medium">
            Review by{" "}
            <input type="date" name="reviewBy" defaultValue={a?.reviewBy ?? ""} className={field} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="markReviewed" /> Mark as reviewed (I checked it against the official sources; no [VERIFY] left)
          </label>
        </div>
      </ActionForm>
    </section>
  );
}
