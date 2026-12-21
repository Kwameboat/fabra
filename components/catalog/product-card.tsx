import { BadgeCheck } from "lucide-react";
import Link from "next/link";
import { bulkPrice, PLATFORM_LABELS, type ProductSummary } from "@/lib/catalog/types";
import { convertMinor } from "@/lib/fx/decimal";
import { formatMoney } from "@/lib/money";
import { productImageSrc } from "@/lib/catalog/image-url";

/** shipPerPcMinor: estimated air freight to Ghana per piece in GHS minor units (see lib/shipping/item-estimate). */
export function ProductCard({ product, cnyToGhs, shipPerPcMinor }: { product: ProductSummary; cnyToGhs: string; shipPerPcMinor?: number | null }) {
  const bulk = bulkPrice(product);
  return (
    <Link
      href={`/p/${product.platform}/${product.productId}`}
      className="group flex h-full flex-col overflow-hidden rounded-2xl bg-white shadow-[var(--shadow-soft)] ring-1 ring-border/70 transition-[box-shadow,transform] duration-300 hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)]"
    >
      <span className="relative block aspect-square overflow-hidden bg-secondary">
        {/* eslint-disable-next-line @next/next/no-img-element -- marketplace CDN images; sizes vary */}
        <img
          src={productImageSrc(product.image)}
          alt=""
          loading="lazy"
          className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
        />
        <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-bold text-ink shadow-sm backdrop-blur">
          {product.platform === "1688" ? "1688 · Wholesale" : PLATFORM_LABELS[product.platform]}
        </span>
        {product.trusted ? (
          <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-kente-green px-2 py-0.5 text-[11px] font-bold text-white shadow-sm">
            <BadgeCheck className="size-3.5" aria-hidden /> Trusted seller
          </span>
        ) : null}
      </span>
      <span className="flex flex-1 flex-col gap-1.5 p-3">
        <span className="line-clamp-2 text-sm font-medium leading-snug text-ink">{product.titleEn}</span>
        <span className="mt-auto flex items-baseline gap-1">
          <span className="font-display text-lg font-bold tracking-tight">≈ {formatMoney(convertMinor(product.priceFen, cnyToGhs))}</span>
          <span className="text-xs text-muted-foreground">/pc</span>
        </span>
        {shipPerPcMinor ? (
          <span className="text-xs text-muted-foreground">+ ≈ {formatMoney(shipPerPcMinor)} air shipping/pc</span>
        ) : null}
        {bulk ? (
          <span className="text-xs font-semibold text-kente-green">
            ≈ {formatMoney(convertMinor(bulk.priceFen, cnyToGhs))}/pc at {bulk.minQty}+ pcs
          </span>
        ) : null}
        {product.moq > 1 || product.sellerRating ? (
          <span className="text-xs text-muted-foreground">
            {product.moq > 1 ? `Min ${product.moq} pcs` : ""}
            {product.moq > 1 && product.sellerRating ? " · " : ""}
            {product.sellerRating ? `★ ${product.sellerRating.toFixed(1)}` : ""}
          </span>
        ) : null}
      </span>
    </Link>
  );
}
