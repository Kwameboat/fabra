import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ShipLanding } from "@/components/ship/ship-landing";
import { ROUTE_PAGES } from "@/lib/shipping/countries";

interface Props {
  params: Promise<{ route: string }>;
}

// Rendered per request (presets come from the database); still server-rendered HTML for search engines.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { route } = await params;
  const page = ROUTE_PAGES.find((r) => r.slug === route);
  if (!page) return {};
  return {
    title: `Shipping from ${page.label} to Ghana: cost calculator`,
    description: `How much does it cost to ship from ${page.label} to Ghana? Compare air freight, sea freight and express courier prices and transit times, then book.`,
  };
}

export default async function RoutePage({ params }: Props) {
  const { route } = await params;
  const page = ROUTE_PAGES.find((r) => r.slug === route);
  if (!page) notFound();
  return (
    <ShipLanding
      heading={`Shipping from ${page.label} to Ghana`}
      intro={`Estimate the cost of sending boxes, phones, appliances or a full container from ${page.label} to Ghana. Compare air, sea and express, with transit times.`}
      origin={page.origin}
    />
  );
}
