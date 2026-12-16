import Image from "next/image";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

/** Mark + wordmark lockup. The wordmark is live text so it stays crisp and translatable. */
export function Logo({ className, reversed = false, size = 32 }: { className?: string; reversed?: boolean; size?: number }) {
  return (
    <span className={cn("inline-flex items-center", className)} style={{ gap: Math.round(size * 0.27) }}>
      <Image src="/brand/fabra-mark.svg" alt="" width={size} height={size} priority unoptimized />
      <span
        className={cn("font-display font-bold", reversed ? "text-white" : "text-ink")}
        style={{ fontSize: size * 0.7, letterSpacing: "-0.03em", lineHeight: 1 }}
      >
        {BRAND.name}
      </span>
    </span>
  );
}

export function KenteStripe({ className }: { className?: string }) {
  return <div aria-hidden className={cn("kente-stripe", className)} />;
}
