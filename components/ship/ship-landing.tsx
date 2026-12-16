import Link from "next/link";
import { EstimatorForm } from "@/components/ship/estimator-form";
import { GH_REGIONS } from "@/lib/pricing/delivery";
import { countryOptions, ROUTE_PAGES } from "@/lib/shipping/countries";
import { listPresets } from "@/lib/shipping/service";

/** Server-rendered calculator page (indexable), shared by /ship and the /ship/<route> pages. */
export async function ShipLanding({ heading, intro, origin }: { heading: string; intro: string; origin?: string }) {
  const presets = (await listPresets()).map((p) => ({
    slug: p.slug,
    name: p.name,
    icon: p.icon,
    weightKg: Number(p.weightKg),
    lengthCm: Number(p.lengthCm),
    widthCm: Number(p.widthCm),
    heightCm: Number(p.heightCm),
  }));
  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h1 className="text-3xl font-bold leading-tight">{heading}</h1>
        <p className="text-muted-foreground">{intro}</p>
      </section>
      <EstimatorForm countries={countryOptions()} regions={GH_REGIONS} presets={presets} defaultOrigin={origin} />
      <section className="space-y-2 text-sm text-muted-foreground">
        <h2 className="font-display text-base font-bold text-ink">How the estimate works</h2>
        <p>
          Air and express are charged on the higher of the real weight and the size weight (length × width × height ÷ 6000 for air, ÷ 5000 for express). Sea
          freight in a shared container is charged per cubic metre or per tonne, whichever is more. You get a price range for each method, because the final
          price depends on the measured weight and size.
        </p>
        <nav aria-label="Popular routes" className="flex flex-wrap gap-x-4 gap-y-1">
          {ROUTE_PAGES.map((r) => (
            <Link key={r.slug} href={`/ship/${r.slug}`} className="underline">
              Shipping from {r.label} to Ghana
            </Link>
          ))}
        </nav>
      </section>
    </div>
  );
}
