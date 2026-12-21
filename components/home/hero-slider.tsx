import type { CSSProperties } from "react";
import { ArrowRight, MessageCircleQuestion, PackageCheck, Plane, ShoppingBag, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { Slider } from "./slider";

interface Slide {
  eyebrow: string;
  title: string;
  body: string;
  cta: string;
  href: string;
  icon: LucideIcon;
  /** Photo key in /public/home (hero-<key>-{640,960,1440}.webp) and its alt text. */
  image: string;
  alt: string;
  /** Solid colour the photo fades into behind the text. */
  tint: string;
  /** Background, text and accent classes for the slide's theme. */
  theme: { text: string; muted: string; chip: string; button: string };
}

const SLIDES: Slide[] = [
  {
    eyebrow: "1688 wholesale · Taobao · Tmall",
    title: "Factory prices from China. Pay in cedis.",
    body: "Buy straight from 1688 suppliers, or paste any product link, and see the full price in GHS before you pay.",
    cta: "Find a product",
    href: "/search?mode=text",
    icon: ShoppingBag,
    image: "buy",
    alt: "Red and black shopping bags",
    tint: "#e9a800",
    theme: {
      text: "text-ink",
      muted: "text-ink/75",
      chip: "bg-ink/10 text-ink",
      button: "bg-ink text-white",
    },
  },
  {
    eyebrow: "Air · Sea · Door to door",
    title: "Ship anything to Ghana",
    body: "From anywhere in the world. Get a price range in seconds, no sign-up.",
    cta: "Calculate shipping",
    href: "/ship",
    icon: Plane,
    image: "ship",
    alt: "Container ship being loaded at a port",
    tint: "#161616",
    theme: {
      text: "text-white",
      muted: "text-white/75",
      chip: "bg-kente-gold/20 text-kente-gold",
      button: "bg-kente-gold text-ink",
    },
  },
  {
    eyebrow: "Mobile Money · Visa · Mastercard",
    title: "Pay the way you already pay",
    body: "MoMo or card through Paystack. No dollar card, no Alipay, no stress.",
    cta: "Start shopping",
    href: "/search?mode=text",
    icon: Wallet,
    image: "pay",
    alt: "Hand holding a bank card while paying on a laptop",
    tint: "#00704a",
    theme: {
      text: "text-white",
      muted: "text-white/80",
      chip: "bg-white/15 text-white",
      button: "bg-white text-ink",
    },
  },
  {
    eyebrow: "WhatsApp updates at every step",
    title: "Track it from factory to your door",
    body: "Bought, shipped, cleared, ready: you always know where your order is.",
    cta: "My orders",
    href: "/orders",
    icon: PackageCheck,
    image: "track",
    alt: "Warehouse full of parcels ready to ship",
    tint: "#c8102e",
    theme: {
      text: "text-white",
      muted: "text-white/80",
      chip: "bg-white/15 text-white",
      button: "bg-white text-ink",
    },
  },
  {
    eyebrow: "Customs · Duty · Freight",
    title: `Questions? Ask ${BRAND.assistantName}`,
    body: "Clear answers on duty, prohibited items and paying suppliers, any time.",
    cta: "Ask a question",
    href: "/ask",
    icon: MessageCircleQuestion,
    image: "ask",
    alt: "Woman typing a question on a laptop",
    tint: "#ffe7a3",
    theme: {
      text: "text-ink",
      muted: "text-ink/75",
      chip: "bg-kente-red/10 text-kente-red",
      button: "bg-ink text-white",
    },
  },
];

/** Slider 1: full-width promo banners for FaBraH's main services. */
const SIZES = "(min-width: 1024px) 72rem, 100vw";

/**
 * Slider 1: full-width promo banners. On phones the photo fills the card under a colour wash;
 * from tablet up it sits on the right and fades into the slide colour behind the text. On
 * laptops the slider breaks out of the narrow text column to up to 72rem wide.
 */
export function HeroSlider() {
  return (
    <div className="lg:mx-[calc((46rem-min(100vw-4rem,72rem))/2)]">
      <Slider label="What FaBraH does" slideClassName="w-full" trackClassName="lg:mx-0 lg:scroll-px-0 lg:px-0" dots autoplayMs={5500}>
        {SLIDES.map((s, i) => {
          const Icon = s.icon;
          const src = (w: number) => `/home/hero-${s.image}-${w}.webp`;
          return (
            <Link
              key={s.title}
              href={s.href}
              style={{ "--tint": s.tint } as CSSProperties}
              className={cn(
                "group relative flex h-full flex-col overflow-hidden rounded-2xl bg-[var(--tint)] p-5 pb-7 shadow-md sm:p-8 sm:pb-10 md:min-h-80 md:flex-row md:items-center lg:min-h-[22rem] lg:p-10",
                s.theme.text,
              )}
            >
              {/* Photo: a band across the top on phones; from tablet up it fills the right side. */}
              <span className="relative -mx-5 -mt-5 mb-4 block h-40 overflow-hidden sm:-mx-8 sm:-mt-8 sm:h-48 md:absolute md:inset-y-0 md:right-0 md:m-0 md:h-auto md:w-[62%]">
                {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized static webp; next/image would add client JS to the home budget */}
                <img
                  src={src(960)}
                  srcSet={`${src(640)} 640w, ${src(960)} 960w, ${src(1440)} 1440w`}
                  sizes={SIZES}
                  alt={s.alt}
                  loading={i === 0 ? "eager" : "lazy"}
                  fetchPriority={i === 0 ? "high" : "auto"}
                  decoding="async"
                  className="size-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
                />
                {/* Fade into the slide colour: downwards on phones, leftwards from tablet up. */}
                <span
                  aria-hidden
                  className="absolute inset-0 bg-[linear-gradient(0deg,var(--tint)_0%,transparent_45%)] md:bg-[linear-gradient(90deg,var(--tint)_0%,color-mix(in_srgb,var(--tint)_70%,transparent)_18%,transparent_55%)]"
                />
              </span>
              <span
                aria-hidden
                className="absolute inset-x-0 bottom-0 h-1.5 [background:linear-gradient(90deg,#c8102e_0_33.3%,#e9a800_33.3%_66.6%,#00704a_66.6%)]"
              />
              <span aria-hidden className="absolute right-4 top-4 grid size-11 place-items-center rounded-xl bg-white/85 text-ink shadow-sm backdrop-blur sm:right-6 sm:top-6 sm:size-12">
                <Icon className="size-6" strokeWidth={1.75} />
              </span>

              <span className="relative flex flex-col gap-2 sm:gap-3 md:max-w-[44%]">
                <span className={cn("w-fit rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide sm:text-xs", s.theme.chip)}>
                  {s.eyebrow}
                </span>
                <span className="font-display text-2xl font-bold leading-tight tracking-[-0.02em] sm:text-3xl lg:text-4xl">{s.title}</span>
                <span className={cn("text-sm sm:text-base lg:text-lg", s.theme.muted)}>{s.body}</span>
                <span
                  className={cn(
                    "mt-1 inline-flex w-fit items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold shadow-sm transition-transform group-hover:translate-x-0.5 sm:px-5 sm:py-2.5 sm:text-base",
                    s.theme.button,
                  )}
                >
                  {s.cta} <ArrowRight className="size-4" aria-hidden />
                </span>
              </span>
            </Link>
          );
        })}
      </Slider>
    </div>
  );
}
