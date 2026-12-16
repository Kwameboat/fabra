import { AppHeader } from "@/components/layout/app-header";
import { BottomNav } from "@/components/layout/bottom-nav";

/** Customer app shell: mobile-first header, single column, bottom navigation. */
export default function CustomerLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <AppHeader />
      <main id="main" className="mx-auto max-w-3xl px-4 pb-28 pt-4">
        {children}
      </main>
      <BottomNav />
    </>
  );
}
