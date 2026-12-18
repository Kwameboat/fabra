import { redirect } from "next/navigation";
import { PhotoSearch } from "@/components/catalog/photo-search";
import { ProductCard } from "@/components/catalog/product-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { parseProductInput } from "@/lib/catalog/resolve-short-link";
import { getCatalog, searchProductsCached } from "@/lib/catalog/service";
import type { ProductSummary } from "@/lib/catalog/types";
import { chatVisitor } from "@/lib/ai/visitor";
import { getCurrentRates } from "@/lib/fx/service";
import { logger } from "@/lib/logger";
import { getStorage } from "@/lib/storage";

export const metadata = { title: "Find a product" };

interface Props {
  searchParams: Promise<{ url?: string; q?: string; mode?: string; photo?: string }>;
}

export default async function SearchPage({ searchParams }: Props) {
  const { url, q, mode, photo } = await searchParams;

  let linkError: string | null = null;
  if (url?.trim()) {
    const parsed = await parseProductInput(url);
    if (parsed) redirect(`/p/${parsed.platform}/${parsed.productId}`);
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
      ? await Promise.all([searchOrEmpty(() => searchProductsCached(query)), getCurrentRates()])
      : [[], null];
  const results = found ?? [];
  const searchError =
    found === null
      ? photoPath
        ? "Photo search isn't available right now. Try typing what you're looking for, or paste the product link."
        : "Search isn't available right now. Please try again in a few minutes, or paste the product link."
      : null;
  const label = photoPath ? "your photo" : `“${query}”`;

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Find a product</h1>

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
        <Input id="q" name="q" defaultValue={query} placeholder="e.g. running shoes, wig, LED strip" />
        <Button type="submit">Search</Button>
      </form>

      {searchError ? (
        <Card role="alert" className="border-destructive">
          <p className="font-medium text-destructive">{searchError}</p>
        </Card>
      ) : (query || photoPath) && fx ? (
        results.length > 0 ? (
          <>
            <p className="text-sm text-muted-foreground">
              {results.length} result{results.length === 1 ? "" : "s"} for {label}. Prices are approximate before shipping.
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {results.map((r) => (
                <ProductCard key={`${r.platform}:${r.productId}`} product={r} cnyToGhs={fx.CNY_GHS} />
              ))}
            </div>
          </>
        ) : (
          <p className="text-muted-foreground">Nothing found for {label}. Try other words, or paste the product link.</p>
        )
      ) : null}
    </section>
  );
}
