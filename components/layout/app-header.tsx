import { Search, ShoppingCart, UserRound } from "lucide-react";
import Link from "next/link";
import { KenteStripe, Logo } from "@/components/brand/logo";

const iconLink =
  "flex size-11 items-center justify-center rounded-full text-ink transition-colors hover:bg-secondary";

export function AppHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-border/60 bg-white/85 backdrop-blur-xl backdrop-saturate-150">
      <KenteStripe className="h-[3px]" />
      <div className="mx-auto flex h-15 max-w-3xl items-center justify-between gap-2 px-4">
        <Link href="/" aria-label="FaBraH home" className="flex min-h-11 items-center">
          <Logo size={32} />
        </Link>
        <nav aria-label="Quick links" className="flex items-center gap-0.5">
          <Link href="/search?mode=text" aria-label="Search products" className={iconLink}>
            <Search className="size-[22px]" strokeWidth={2.2} aria-hidden />
          </Link>
          <Link href="/cart" aria-label="Cart" className={iconLink}>
            <ShoppingCart className="size-[22px]" strokeWidth={2.2} aria-hidden />
          </Link>
          <Link href="/profile" aria-label="Account" className={iconLink}>
            <UserRound className="size-[22px]" strokeWidth={2.2} aria-hidden />
          </Link>
        </nav>
      </div>
    </header>
  );
}
