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
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t bg-white pb-[env(safe-area-inset-bottom)]">
      <ul className="mx-auto grid max-w-3xl grid-cols-5">
        {ITEMS.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium",
                  active ? "text-ink" : "text-muted-foreground",
                )}
              >
                <span className={cn("rounded-full px-3 py-0.5", active && "bg-primary")}>
                  <Icon className="size-5" aria-hidden />
                </span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
