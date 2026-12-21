import { Flame } from "lucide-react";
import { connection } from "next/server";
import { ProductCard } from "@/components/catalog/product-card";
import { cardShipping } from "@/lib/catalog/card-shipping";
import { getTrendingProducts } from "@/lib/catalog/trending";
import { getCurrentRates } from "@/lib/fx/service";
import { logger } from "@/lib/logger";
import { SectionHeading } from "./category-slider";
import { Slider } from "./slider";

/**
 * Slider 3: Ghana best-sellers that are very cheap on 1688 and light to ship (lib/catalog/trending),
 * with item price and estimated air shipping per piece in cedis. Streams in after the rest of the page.
 */
export async function TrendingSlider() {
  await connection(); // live prices and catalogue: render per request, never at build time
  const data = await Promise.all([getTrendingProducts(), getCurrentRates()]).catch((err: unknown) => {
    logger.warn({ err: String(err) }, "Home trending slider unavailable");
    return null;
  });
  if (!data || data[0].length === 0) return null;
  const [products, fx] = data;
  const shipping = await cardShipping(products);

  return (
    <section aria-labelledby="home-trending" className="space-y-3">
      <TrendingHeading />
      <Slider label="Ghana best-sellers from 1688" slideClassName="w-44 sm:w-48">
        {products.map((p) => (
          <ProductCard key={`${p.platform}:${p.productId}`} product={p} cnyToGhs={fx.CNY_GHS} shipPerPcMinor={shipping.get(`${p.platform}:${p.productId}`)} />
        ))}
      </Slider>
      <p className="text-xs text-muted-foreground">Cheap on 1688 and light to ship. Air shipping per piece is an estimate; tap for your full price in GHS.</p>
    </section>
  );
}

function TrendingHeading() {
  return (
    <div className="flex items-center gap-2">
      <span className="grid size-7 place-items-center rounded-full bg-kente-red text-white">
        <Flame className="size-4" aria-hidden />
      </span>
      <div className="flex-1">
        <SectionHeading id="home-trending" title="Ghana best-sellers from 1688" href="/search?mode=text" linkLabel="Search more" />
      </div>
    </div>
  );
}

/** Placeholder while trending products load. */
export function TrendingSkeleton() {
  return (
    <div aria-hidden className="space-y-3">
      <div className="h-7 w-48 animate-pulse rounded-xl bg-secondary" />
      <div className="flex gap-3 overflow-hidden">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="w-40 shrink-0 space-y-2 rounded-2xl bg-white p-2 ring-1 ring-border/70">
            <div className="aspect-square animate-pulse rounded-xl bg-secondary" />
            <div className="h-3 w-full animate-pulse rounded bg-secondary" />
            <div className="h-3 w-2/3 animate-pulse rounded bg-secondary" />
          </div>
        ))}
      </div>
    </div>
  );
}
