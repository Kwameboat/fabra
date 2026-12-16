import Link from "next/link";
import { KenteStripe, Logo } from "@/components/brand/logo";

export function AppHeader() {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
        <Link href="/" aria-label="FaBra home" className="flex min-h-11 items-center">
          <Logo size={30} />
        </Link>
        <Link href="/profile" className="flex min-h-11 items-center px-2 text-sm font-medium text-ink underline-offset-4 hover:underline">
          Account
        </Link>
      </div>
      <KenteStripe />
    </header>
  );
}
