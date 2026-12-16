import Link from "next/link";
import { PageTitle, Table } from "@/components/admin/table";
import { listArticles } from "@/lib/admin/assistant";

export const metadata = { title: "Knowledge base" };

export default async function ArticlesPage() {
  const rows = await listArticles();
  const today = new Date().toISOString().slice(0, 10);
  return (
    <section className="space-y-4">
      <PageTitle aside={<Link href="/admin/assistant/articles/new" className="rounded-md bg-primary px-3 py-2 text-sm font-semibold">New article</Link>}>Knowledge base</PageTitle>
      <p className="text-sm text-muted-foreground">Only published articles are searched by the assistant. Seeded articles are drafts with [VERIFY] placeholders: check each against the listed official sources, fill in the figures, then tick &quot;Mark as reviewed&quot;.</p>
      <Table>
        <thead>
          <tr>
            <th>Title</th>
            <th>Category</th>
            <th>Status</th>
            <th>Reviewed</th>
            <th>Review by</th>
            <th>Chunks</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ a, chunks }) => (
            <tr key={a.id}>
              <td>
                <Link href={`/admin/assistant/articles/${a.id}`} className="underline">
                  {a.title}
                </Link>
              </td>
              <td>{a.category}</td>
              <td>{a.status}</td>
              <td>{a.needsReview ? <span className="font-medium text-destructive">needs review</span> : a.lastReviewedAt?.toISOString().slice(0, 10)}</td>
              <td className={a.reviewBy && a.reviewBy <= today ? "font-medium text-destructive" : undefined}>{a.reviewBy ?? ""}</td>
              <td>{chunks}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}
