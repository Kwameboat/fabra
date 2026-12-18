"use client";

import { Home, MessageCircleQuestion, Package, Ship, User } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { clsx as cn } from "clsx";

const ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/ship", label: "Ship", icon: Ship },
  { href: "/ask", label: "Ask", icon: MessageCircleQuestion },
  { href: "/orders", label: "Orders", icon: Package },
  { href: "/profile", label: "Profile", icon: User },
] as const;

export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 [background:linear-gradient(to_top,var(--color-paper)_55%,transparent)]"
    >
      <ul className="mx-auto grid max-w-md grid-cols-5 rounded-[1.4rem] bg-ink p-1.5 shadow-[0_14px_34px_-12px_rgb(22_22_22/0.55)] ring-1 ring-white/10">
        {ITEMS.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-semibold transition-colors",
                  active ? "bg-primary text-ink" : "text-white/70 hover:text-white",
                )}
              >
                <Icon className="size-5" strokeWidth={active ? 2.4 : 2} aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
