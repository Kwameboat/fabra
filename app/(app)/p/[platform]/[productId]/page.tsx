import { ExternalLink, Star } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui/card";
import { canonicalProductUrl } from "@/lib/catalog/parse-url";
import { getProductCached } from "@/lib/catalog/service";
import { PLATFORM_LABELS, platformSchema, ProductNotFoundError } from "@/lib/catalog/types";
import { convertMinor } from "@/lib/fx/decimal";
import { getCurrentRates } from "@/lib/fx/service";
import { formatMoney } from "@/lib/money";
import { BuyForm } from "./buy-form";
import { productImageSrc } from "@/lib/catalog/image-url";

interface Props {
  params: Promise<{ platform: string; productId: string }>;
}

async function load(params: Props["params"]) {
  const { platform: rawPlatform, productId } = await params;
  const platform = platformSchema.safeParse(rawPlatform);
  if (!platform.success || !/^\d{1,20}$/.test(productId)) notFound();
  try {
    return await getProductCached(platform.data, productId);
  } catch (err) {
    if (err instanceof ProductNotFoundError) notFound();
    throw err;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await load(params);
  return { title: product.titleEn, robots: { index: false } };
}

export default async function ProductPage({ params }: Props) {
  const [product, fx] = await Promise.all([load(params), getCurrentRates()]);
  const prices = product.variants.map((v) => v.priceFen);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const ghs = (fen: number) => formatMoney(convertMinor(fen, fx.CNY_GHS));

  return (
    <article className="space-y-4">
      <div className="-mx-4 flex snap-x snap-mandatory gap-2 overflow-x-auto px-4">
        {product.images.map((src, i) => (
          // eslint-disable-next-line @next/next/no-img-element -- marketplace CDN images
          <img
            key={src}
            src={productImageSrc(src)}
            alt={i === 0 ? product.titleEn : ""}
            loading={i === 0 ? "eager" : "lazy"}
            className="aspect-square w-[85%] shrink-0 snap-center rounded-lg bg-secondary object-cover sm:w-80"
          />
        ))}
      </div>

      <header className="space-y-1">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{PLATFORM_LABELS[product.platform]}</p>
        <h1 className="text-xl font-bold leading-snug">{product.titleEn}</h1>
        {product.title !== product.titleEn ? <p className="text-sm text-muted-foreground" lang="zh">{product.title}</p> : null}
        <p className="text-lg">
          <span className="font-bold">≈ {min === max ? ghs(min) : `${ghs(min)} – ${ghs(max)}`}</span>
          <span className="text-sm text-muted-foreground"> per piece, before shipping</span>
        </p>
        {product.moq > 1 ? (
          <p className="inline-block rounded bg-primary px-2 py-0.5 text-sm font-semibold text-ink">Minimum order: {product.moq} pieces</p>
        ) : null}
      </header>

      {product.priceTiers.length > 1 ? (
        <Card>
          <p className="mb-2 text-sm font-semibold">Buy more, pay less</p>
          <ul className="grid grid-cols-3 gap-2 text-center text-sm">
            {product.priceTiers.map((t) => (
              <li key={t.minQty} className="rounded bg-secondary p-2">
                <span className="block font-bold">{ghs(t.priceFen)}</span>
                <span className="text-muted-foreground">{t.minQty}+ pcs</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card>
        <BuyForm platform={product.platform} productId={product.productId} variants={product.variants} moq={product.moq} />
      </Card>

      <Card className="space-y-1 text-sm">
        <p>
          <span className="text-muted-foreground">Seller:</span> {product.sellerName}
        </p>
        {product.sellerRating !== null ? (
          <p className="flex items-center gap-1">
            <Star className="size-4 fill-primary text-ink" aria-hidden /> {product.sellerRating.toFixed(1)} seller rating
          </p>
        ) : null}
        <a
          href={canonicalProductUrl(product.platform, product.productId)}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="inline-flex min-h-11 items-center gap-1 underline"
        >
          View the original listing <ExternalLink className="size-4" aria-hidden />
        </a>
      </Card>
    </article>
  );
}
