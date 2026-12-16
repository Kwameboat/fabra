import { Camera } from "lucide-react";
import { redirect } from "next/navigation";
import { ProductCard } from "@/components/catalog/product-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { parseProductInput } from "@/lib/catalog/resolve-short-link";
import { getCatalog } from "@/lib/catalog/service";
import { getCurrentRates } from "@/lib/fx/service";

export const metadata = { title: "Find a product" };

interface Props {
  searchParams: Promise<{ url?: string; q?: string; mode?: string }>;
}

export default async function SearchPage({ searchParams }: Props) {
  const { url, q, mode } = await searchParams;

  let linkError: string | null = null;
  if (url?.trim()) {
    const parsed = await parseProductInput(url);
    if (parsed) redirect(`/p/${parsed.platform}/${parsed.productId}`);
    linkError = "We couldn't read that link. Paste a product page link from 1688, Taobao, Tmall, Pinduoduo or AliExpress.";
  }

  const query = q?.trim() ?? "";
  const [results, fx] = query ? await Promise.all([getCatalog().searchByText(query), getCurrentRates()]) : [[], null];

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Find a product</h1>

      {linkError ? (
        <Card role="alert" className="border-destructive">
          <p className="font-medium text-destructive">{linkError}</p>
        </Card>
      ) : null}

      {mode === "photo" ? (
        <Card className="flex items-start gap-3">
          <Camera className="mt-0.5 size-6 shrink-0" aria-hidden />
          <p className="text-sm text-muted-foreground">
            Photo search is coming soon (it uses FaBra Assistant). For now, paste a link or type what you&apos;re looking for.
          </p>
        </Card>
      ) : null}

      <form action="/search" method="get" className="flex gap-2" role="search">
        <label htmlFor="q" className="sr-only">
          What are you looking for?
        </label>
        <Input id="q" name="q" defaultValue={query} placeholder="e.g. running shoes, wig, LED strip" />
        <Button type="submit">Search</Button>
      </form>

      {query && fx ? (
        results.length > 0 ? (
          <>
            <p className="text-sm text-muted-foreground">
              {results.length} result{results.length === 1 ? "" : "s"} for “{query}”. Prices are approximate before shipping.
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {results.map((r) => (
                <ProductCard key={`${r.platform}:${r.productId}`} product={r} cnyToGhs={fx.CNY_GHS} />
              ))}
            </div>
          </>
        ) : (
          <p className="text-muted-foreground">Nothing found for “{query}”. Try other words, or paste the product link.</p>
        )
      ) : null}
    </section>
  );
}
