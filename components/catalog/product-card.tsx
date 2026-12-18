import Link from "next/link";
import { PLATFORM_LABELS, type ProductSummary } from "@/lib/catalog/types";
import { convertMinor } from "@/lib/fx/decimal";
import { formatMoney } from "@/lib/money";
import { productImageSrc } from "@/lib/catalog/image-url";

export function ProductCard({ product, cnyToGhs }: { product: ProductSummary; cnyToGhs: string }) {
  return (
    <Link
      href={`/p/${product.platform}/${product.productId}`}
      className="block h-full overflow-hidden rounded-lg border bg-white hover:border-ink"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- marketplace CDN images; sizes vary */}
      <img src={productImageSrc(product.image)} alt="" loading="lazy" className="aspect-square w-full bg-secondary object-cover" />
      <div className="space-y-1 p-2">
        {product.trusted ? (
          <p className="inline-block rounded bg-green-100 px-1.5 py-0.5 text-xs font-semibold text-green-800">✓ Trusted seller</p>
        ) : null}
        <p className="line-clamp-2 text-sm font-medium">{product.titleEn}</p>
        <p className="text-sm">
          <span className="font-bold">≈ {formatMoney(convertMinor(product.priceFen, cnyToGhs))}</span>
          <span className="text-muted-foreground"> /pc</span>
        </p>
        <p className="text-xs text-muted-foreground">
          {PLATFORM_LABELS[product.platform]}
          {product.moq > 1 ? ` · min ${product.moq}` : ""}
          {product.sellerRating ? ` · ★ ${product.sellerRating.toFixed(1)}` : ""}
        </p>
      </div>
    </Link>
  );
}
