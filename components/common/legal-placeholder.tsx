import { Card } from "@/components/ui/card";

export function LegalPlaceholder({ title }: { title: string }) {
  return (
    <article className="space-y-4">
      <h1 className="text-2xl font-bold">{title}</h1>
      <Card className="border-destructive">
        <p className="font-semibold text-destructive">Placeholder text: to be reviewed by a Ghanaian lawyer before launch.</p>
        <p className="mt-2 text-sm text-muted-foreground">
          The full draft is written in milestone M8. It will cover the Data Protection Act, 2012 (Act 843) obligations,
          including how to export or delete your data from your Profile.
        </p>
      </Card>
    </article>
  );
}
