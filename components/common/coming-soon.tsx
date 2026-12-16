import { Card } from "@/components/ui/card";

/** Placeholder for screens built in later milestones. */
export function ComingSoon({ title, milestone, children }: { title: string; milestone: string; children?: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">{title}</h1>
      <Card>
        <p className="text-muted-foreground">{children}</p>
        <p className="mt-2 text-xs text-muted-foreground">Arrives in milestone {milestone}.</p>
      </Card>
    </section>
  );
}
