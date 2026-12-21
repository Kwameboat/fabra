import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { requireStaff } from "@/lib/auth/session";
import { formatPhone } from "@/lib/phone";

export const metadata = { title: { default: "Admin", template: "%s · FaBraH admin" }, robots: { index: false } };
export const dynamic = "force-dynamic";

const NAV = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/orders", label: "Orders" },
  { href: "/admin/batches", label: "Batches" },
  { href: "/admin/customers", label: "Customers" },
  { href: "/admin/catalogue", label: "Catalogue" },
  { href: "/admin/leads", label: "Shipping leads" },
  { href: "/admin/tickets", label: "Support tickets" },
  { href: "/admin/assistant", label: "Assistant" },
  { href: "/admin/config", label: "Pricing & FX" },
  { href: "/admin/config/prohibited", label: "Prohibited items" },
  { href: "/admin/config/pickups", label: "Pickup points" },
  { href: "/admin/shipping", label: "Shipping rates" },
  { href: "/admin/reports", label: "Reports" },
  { href: "/admin/audit", label: "Audit log" },
  { href: "/admin/security", label: "Sign-in security" },
];

/** Staff-only, desktop-friendly shell. Every admin page and action also checks the role itself. */
export default async function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await requireStaff();
  return (
    <div className="min-h-dvh bg-secondary/40 lg:grid lg:grid-cols-[220px_1fr]">
      <aside className="border-b bg-white lg:min-h-dvh lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between gap-2 p-4">
          <Link href="/admin" className="flex items-center gap-2">
            <Logo size={24} />
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Admin</span>
          </Link>
        </div>
        <nav aria-label="Admin">
          <ul className="flex gap-1 overflow-x-auto px-2 pb-2 lg:flex-col lg:overflow-visible">
            {NAV.map((n) => (
              <li key={n.href}>
                <Link href={n.href} className="block whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium hover:bg-secondary">
                  {n.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <p className="hidden px-5 py-4 text-xs text-muted-foreground lg:block">
          {formatPhone(user.phone)} · {user.role}
          <br />
          <Link href="/" className="underline">
            Back to the app
          </Link>
        </p>
      </aside>
      <main id="main" className="min-w-0 p-4 lg:p-6">
        {children}
      </main>
    </div>
  );
}
