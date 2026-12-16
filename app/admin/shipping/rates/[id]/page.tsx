import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/admin/action-form";
import { RateCardFields } from "@/components/admin/rate-card-fields";
import { PageTitle } from "@/components/admin/table";
import { Card } from "@/components/ui/card";
import { getRateCard, rateCardRecord } from "@/lib/admin/shipping";
import { rateCardAction } from "../../actions";

export const metadata = { title: "Rate card" };

export default async function RateCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const card = /^[0-9a-f-]{36}$/.test(id) ? await getRateCard(id) : null;
  if (!card) notFound();
  return (
    <section className="space-y-4">
      <PageTitle aside={<Link href="/admin/shipping" className="text-sm underline">All rate cards</Link>}>{card.name}</PageTitle>
      <p className="text-sm text-muted-foreground">
        Version {card.version}
        {card.isPlaceholder ? " · PLACEHOLDER rates: replace with your forwarder's rate sheet" : ""}. Saving creates a new version; estimates already given keep the version they used.
      </p>
      <Card>
        <ActionForm action={rateCardAction} submit="Save rate card" inline>
          <RateCardFields r={rateCardRecord(card)} />
        </ActionForm>
      </Card>
    </section>
  );
}
