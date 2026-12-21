import { ArrowRight, Camera, Download, MessageCircleQuestion, PackageCheck, Search, Ship, Wallet } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { CategorySlider, SectionHeading } from "@/components/home/category-slider";
import { HeroSlider } from "@/components/home/hero-slider";
import { TrendingSkeleton, TrendingSlider } from "@/components/home/trending-slider";
import { BRAND } from "@/lib/brand";

const STEPS = [
  { icon: Search, title: "Find it", body: "Paste a 1688 link (or Taobao, AliExpress), or just type what you want." },
  { icon: Wallet, title: "Pay in cedis", body: "See the full price in GHS first. Pay with MoMo or card." },
  { icon: PackageCheck, title: "We bring it", body: "We buy, ship by air or sea, clear customs and update you on WhatsApp." },
];

export default function HomePage() {
  const [lead, ...rest] = BRAND.tagline.split(". ");
  return (
    <div className="space-y-9">
      {/* Hero: one box for links and words. */}
      <section className="animate-rise relative -mx-1 overflow-hidden rounded-[1.75rem] bg-ink px-5 pb-6 pt-7 text-white shadow-[var(--shadow-lift)] sm:px-8 sm:pb-8 sm:pt-10">
        <div aria-hidden className="kente-weave absolute inset-0" />
        <div aria-hidden className="absolute -right-16 -top-20 size-56 rounded-full bg-kente-gold/25 blur-3xl" />
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-1.5 [background:linear-gradient(90deg,#c8102e_0_33.3%,#e9a800_33.3%_66.6%,#00704a_66.6%)]" />
        <div className="relative space-y-5">
          <p className="w-fit rounded-full bg-white/10 px-3 py-1 text-xs font-semibold tracking-wide text-kente-gold ring-1 ring-white/15">
            Shop China · Ship to Ghana · Pay in GHS
          </p>
          <h1 className="text-[2.15rem] font-extrabold leading-[1.05] sm:text-5xl">
            {lead}. <span className="text-kente-gold">{rest.join(". ")}</span>
          </h1>
          <p className="max-w-lg text-[15px] leading-relaxed text-white/75 sm:text-base">
            Buy at factory prices on 1688, China&apos;s biggest wholesale market, or shop Taobao, Tmall and AliExpress. We quote it in cedis, buy it and bring it to your door.
          </p>
          <form action="/search" method="get" role="search" className="space-y-2.5">
            <label htmlFor="link" className="sr-only">
              Paste a product link or type what you want
            </label>
            <div className="flex items-center gap-2 rounded-2xl bg-white p-1.5 shadow-[0_10px_30px_-10px_rgb(0_0_0/0.6)] focus-within:ring-4 focus-within:ring-kente-gold/50">
              <Search className="ml-2.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
              <input
                id="link"
                name="url"
                autoComplete="off"
                enterKeyHint="search"
                placeholder="Paste a link or search"
                className="h-12 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-muted-foreground/80"
              />
              <button
                type="submit"
                className="h-12 shrink-0 rounded-xl bg-primary px-5 font-bold text-ink transition-colors hover:bg-[#f2b311] active:scale-[0.98]"
              >
                Find it
              </button>
            </div>
          </form>
          <div className="flex flex-wrap gap-2">
            <HeroChip href="/search?mode=photo" icon={Camera} label="Search by photo" />
            <HeroChip href="/ship" icon={Ship} label="Shipping calculator" />
            <HeroChip href="/ask" icon={MessageCircleQuestion} label="Ask a question" />
          </div>
        </div>
      </section>

      {/* Plain link (no client JS on home); hidden once opened as the installed app. */}
      <Link
        href="/install"
        prefetch={false}
        className="hide-when-installed group flex items-center gap-3 rounded-2xl bg-white p-3.5 shadow-[var(--shadow-soft)] ring-1 ring-border/70"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- static brand icon */}
        <img src="/icons/icon-192.png" alt="" width={48} height={48} className="size-12 shrink-0 rounded-xl" />
        <span className="min-w-0 flex-1">
          <span className="block font-display font-bold leading-tight">Get the {BRAND.name} app</span>
          <span className="text-sm leading-snug text-muted-foreground">Free. Add it to your home screen, no Play Store needed.</span>
        </span>
        <span className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl bg-ink px-3.5 text-sm font-bold text-white">
          <Download className="size-4" aria-hidden /> Install
        </span>
      </Link>

      <CategorySlider />

      <Suspense fallback={<TrendingSkeleton />}>
        <TrendingSlider />
      </Suspense>

      <section aria-labelledby="home-how" className="space-y-4">
        <SectionHeading id="home-how" title="How it works" />
        <ol className="grid gap-3 sm:grid-cols-3">
          {STEPS.map(({ icon: Icon, title, body }, i) => (
            <li key={title} className="relative flex gap-3 rounded-2xl bg-white p-4 shadow-[var(--shadow-soft)] ring-1 ring-border/70 sm:flex-col">
              <span className="relative grid size-11 shrink-0 place-items-center rounded-xl bg-gold-soft text-ink">
                <Icon className="size-5" strokeWidth={2.2} aria-hidden />
                <span className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-ink text-[11px] font-bold text-white">{i + 1}</span>
              </span>
              <span>
                <span className="block font-display text-base font-bold">{title}</span>
                <span className="text-sm leading-relaxed text-muted-foreground">{body}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <HeroSlider />

      <div className="grid gap-3 sm:grid-cols-2">
        <ServiceCard
          href="/ship"
          icon={Ship}
          title="Shipping calculator"
          body="Ship anything from anywhere to Ghana. Get a price range in seconds."
          className="bg-kente-green text-white"
        />
        <ServiceCard
          href="/ask"
          icon={MessageCircleQuestion}
          title={`Ask ${BRAND.assistantName}`}
          body="Customs, duty, freight, paying suppliers: ask anything, any time."
          className="bg-gold-soft text-ink"
        />
      </div>
    </div>
  );
}

function HeroChip({ href, icon: Icon, label }: { href: string; icon: typeof Search; label: string }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-white/10 px-3.5 text-sm font-semibold text-white ring-1 ring-white/15 transition-colors hover:bg-white/20"
    >
      <Icon className="size-4 text-kente-gold" aria-hidden /> {label}
    </Link>
  );
}

function ServiceCard({ href, icon: Icon, title, body, className }: { href: string; icon: typeof Search; title: string; body: string; className: string }) {
  return (
    <Link
      href={href}
      className={`group relative flex h-full items-start gap-3 overflow-hidden rounded-2xl p-5 shadow-[var(--shadow-soft)] transition-transform hover:-translate-y-0.5 ${className}`}
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white/20 ring-1 ring-black/5">
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="flex-1">
        <span className="block font-display text-lg font-bold">{title}</span>
        <span className="text-sm leading-relaxed opacity-80">{body}</span>
      </span>
      <ArrowRight className="mt-1 size-5 shrink-0 transition-transform group-hover:translate-x-1" aria-hidden />
    </Link>
  );
}
