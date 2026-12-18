import { MessageCircle, Smartphone } from "lucide-react";
import { InstallPrompt } from "@/components/layout/install-prompt";
import { Card, CardTitle } from "@/components/ui/card";
import { BRAND } from "@/lib/brand";
import { env } from "@/lib/env";

export const metadata = {
  title: "Get the app",
  description: `Install ${BRAND.name} on your phone in seconds. No Play Store or App Store needed.`,
};

export default function InstallPage() {
  const link = `${env().APP_URL.replace(/\/$/, "")}/install`;
  const share = `https://wa.me/?text=${encodeURIComponent(`Buy from China and pay in cedis with ${BRAND.name}: ${link}`)}`;
  return (
    <section className="space-y-5">
      <header className="space-y-2">
        <span className="grid size-12 place-items-center rounded-2xl bg-ink text-kente-gold">
          <Smartphone className="size-6" aria-hidden />
        </span>
        <h1 className="text-3xl font-bold">Get the {BRAND.name} app</h1>
        <p className="text-muted-foreground">
          Free, small and quick. It opens from your home screen like any other app, and you don&apos;t need the Play Store or App Store.
        </p>
      </header>

      <InstallPrompt always />

      <Card className="space-y-3">
        <CardTitle>Android (Chrome)</CardTitle>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed">
          <li>Open this page in Chrome.</li>
          <li>Tap the <strong>Install</strong> button above, or the ⋮ menu at the top right.</li>
          <li>Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>, then <strong>Install</strong>.</li>
        </ol>
      </Card>

      <Card className="space-y-3">
        <CardTitle>iPhone (Safari)</CardTitle>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed">
          <li>Open this page in Safari.</li>
          <li>Tap the <strong>Share</strong> button at the bottom.</li>
          <li>Scroll down and tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
        </ol>
      </Card>

      <a
        href={share}
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-h-13 items-center justify-center gap-2 rounded-xl bg-[#1f8f4e] px-5 font-bold text-white shadow-[var(--shadow-soft)]"
      >
        <MessageCircle className="size-5" aria-hidden /> Share {BRAND.name} on WhatsApp
      </a>
    </section>
  );
}
