import { Camera, SearchX } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PhotoSearch } from "@/components/catalog/photo-search";
import { ProductCard } from "@/components/catalog/product-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { parseProductInput } from "@/lib/catalog/resolve-short-link";
import { cardShipping } from "@/lib/catalog/card-shipping";
import { getCatalog, searchProductsCached } from "@/lib/catalog/service";
import type { ProductSummary } from "@/lib/catalog/types";
import { chatVisitor } from "@/lib/ai/visitor";
import { getCurrentRates } from "@/lib/fx/service";
import { logger } from "@/lib/logger";
import { getStorage } from "@/lib/storage";

export const metadata = { title: "Find a product" };

const POPULAR = ["Sneakers", "Wigs", "Phone cases", "Handbags", "Smart watch", "LED lights", "Kitchen", "Kids clothes"];

interface Props {
  searchParams: Promise<{ url?: string; q?: string; mode?: string; photo?: string; in?: string }>;
}

export default async function SearchPage({ searchParams }: Props) {
  const { url, q, mode, photo, in: market } = await searchParams;
  // "?in=1688" limits results to 1688 (wholesale); by default 1688 comes first, then other marketplaces.
  const only1688 = market === "1688";

  let linkError: string | null = null;
  if (url?.trim()) {
    const parsed = await parseProductInput(url);
    if (parsed) redirect(`/p/${parsed.platform}/${parsed.productId}`);
    // The home box takes links and plain words: words become a text search.
    if (!/https?:\/\/|www\.|\.(com|cn|net)\b/i.test(url)) redirect(`/search?q=${encodeURIComponent(url.trim().slice(0, 120))}`);
    linkError = "We couldn't read that link. Paste a product page link from 1688, Taobao, Tmall, Pinduoduo or AliExpress.";
  }

  const query = q?.trim() ?? "";
  // Photo results: only for a photo this visitor uploaded.
  let photoPath: string | null = null;
  if (photo && /^chat\/[\w-]+\/[\w-]+\.webp$/.test(photo)) {
    const v = await chatVisitor({ create: false });
    if (photo.startsWith(`chat/${v.userId ?? v.anonId}/`)) photoPath = photo;
  }
  // A catalogue outage or used-up API quota shows a message instead of an error page.
  const searchOrEmpty = async (run: () => Promise<ProductSummary[]>): Promise<ProductSummary[] | null> => {
    try {
      return await run();
    } catch (err) {
      logger.error({ err: String(err), photo: Boolean(photoPath) }, "Catalogue search failed");
      return null;
    }
  };
  const [found, fx] = photoPath
    ? await Promise.all([searchOrEmpty(async () => getCatalog().searchByImage({ url: await getStorage().signedUrl("search-images", photoPath, 600) })), getCurrentRates()])
    : query
      ? await Promise.all([searchOrEmpty(() => searchProductsCached(query, only1688 ? { platform: "1688" } : undefined)), getCurrentRates()])
      : [[], null];
  const results = found ?? [];
  const shipping = results.length ? await cardShipping(results) : new Map<string, number>();
  const searchError =
    found === null
      ? photoPath
        ? "Photo search isn't available right now. Try typing what you're looking for, or paste the product link."
        : "Search isn't available right now. Please try again in a few minutes, or paste the product link."
      : null;
  const label = photoPath ? "your photo" : `“${query}”`;

  return (
    <section className="space-y-4">
      <div className="space-y-1">
        <h1 className="text-3xl font-bold">Find a product</h1>
        <p className="text-sm text-muted-foreground">Factory prices from 1688, China&apos;s biggest wholesale market, first. Taobao and Tmall too.</p>
      </div>

      {linkError ? (
        <Card role="alert" className="border-destructive">
          <p className="font-medium text-destructive">{linkError}</p>
        </Card>
      ) : null}

      {mode === "photo" ? (
        <Card className="space-y-2">
          <p className="text-sm text-muted-foreground">Send a clear photo of the product (or a screenshot). We&apos;ll find similar items on Chinese marketplaces.</p>
          <PhotoSearch />
        </Card>
      ) : null}

      <form action="/search" method="get" className="flex gap-2" role="search">
        <label htmlFor="q" className="sr-only">
          What are you looking for?
        </label>
        {only1688 ? <input type="hidden" name="in" value="1688" /> : null}
        <Input id="q" name="q" defaultValue={query} placeholder="e.g. running shoes, wig, LED strip" autoFocus={mode === "text" && !query} enterKeyHint="search" />
        <Button type="submit" className="px-5">
          Search
        </Button>
      </form>

      {query && !photoPath ? (
        <nav aria-label="Marketplaces" className="flex gap-2">
          <MarketChip href={`/search?q=${encodeURIComponent(query)}`} active={!only1688} label="All marketplaces" />
          <MarketChip href={`/search?q=${encodeURIComponent(query)}&in=1688`} active={only1688} label="1688 wholesale only" />
        </nav>
      ) : null}

      {!query && !photoPath ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-muted-foreground">Popular right now</p>
          <ul className="flex flex-wrap gap-2">
            {POPULAR.map((w) => (
              <li key={w}>
                <Link href={`/search?q=${encodeURIComponent(w)}`} className="inline-flex min-h-10 items-center rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-border transition-colors hover:bg-secondary">
                  {w}
                </Link>
              </li>
            ))}
            {mode !== "photo" ? (
              <li>
                <Link href="/search?mode=photo" className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-sm font-semibold text-white">
                  <Camera className="size-4 text-kente-gold" aria-hidden /> Search by photo
                </Link>
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}

      {searchError ? (
        <Card role="alert" className="border-destructive">
          <p className="font-medium text-destructive">{searchError}</p>
        </Card>
      ) : (query || photoPath) && fx ? (
        results.length > 0 ? (
          <>
            <p className="text-sm text-muted-foreground">
              {results.length} result{results.length === 1 ? "" : "s"} for {label}
              {only1688 ? " on 1688" : ""}. Item prices are approximate; air shipping per piece is an estimate. Buying more? 1688 sellers drop the price at bigger quantities.
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {results.map((r) => (
                <ProductCard key={`${r.platform}:${r.productId}`} product={r} cnyToGhs={fx.CNY_GHS} shipPerPcMinor={shipping.get(`${r.platform}:${r.productId}`)} />
              ))}
            </div>
          </>
        ) : (
          <Card className="py-8 text-center">
            <SearchX className="mx-auto mb-2 size-8 text-muted-foreground" aria-hidden />
            <p className="font-semibold">Nothing found for {label}.</p>
            <p className="text-sm text-muted-foreground">Try other words, or paste the product link.</p>
          </Card>
        )
      ) : null}
    </section>
  );
}

function MarketChip({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`inline-flex min-h-10 items-center rounded-full px-4 text-sm font-semibold ring-1 transition-colors ${active ? "bg-ink text-white ring-ink" : "bg-white ring-border hover:bg-secondary"}`}
    >
      {label}
    </Link>
  );
}
