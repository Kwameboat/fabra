import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { PageTitle, Table } from "@/components/admin/table";
import { listGaps } from "@/lib/admin/assistant";
import { draftFromGapAction, gapStatusAction } from "../actions";

export const metadata = { title: "Knowledge gaps" };

export default async function GapsPage() {
  const gaps = await listGaps();
  const topics = [...new Set(gaps.map((g) => g.topic ?? "other"))];
  return (
    <section className="space-y-4">
      <PageTitle aside={<Link href="/admin/assistant" className="text-sm underline">Assistant</Link>}>Knowledge gaps</PageTitle>
      <p className="text-sm text-muted-foreground">Questions the knowledge base couldn&apos;t answer well. Draft an article (AI first draft, you review before publishing) or dismiss.</p>
      {gaps.length === 0 ? <p>No open gaps.</p> : null}
      {topics.map((topic) => (
        <div key={topic} className="space-y-2">
          <h2 className="text-lg font-bold capitalize">{topic}</h2>
          <Table>
            <thead>
              <tr>
                <th>Question</th>
                <th>Asked</th>
                <th>Last asked</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {gaps
                .filter((g) => (g.topic ?? "other") === topic)
                .map((g) => (
                  <tr key={g.id}>
                    <td className="max-w-md">{g.question}</td>
                    <td>{g.count}×</td>
                    <td>{g.lastSeenAt.toLocaleDateString("en-GB")}</td>
                    <td>
                      <div className="flex flex-wrap gap-2">
                        <ActionForm action={draftFromGapAction} submit="Draft article" inline>
                          <input type="hidden" name="gapId" value={g.id} />
                        </ActionForm>
                        <ActionForm action={gapStatusAction} submit="Dismiss" variant="outline" inline>
                          <input type="hidden" name="gapId" value={g.id} />
                          <input type="hidden" name="status" value="ignored" />
                        </ActionForm>
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </Table>
        </div>
      ))}
    </section>
  );
}
