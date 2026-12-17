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
  /** Background, text and accent classes for the slide's theme. */
  theme: { bg: string; text: string; muted: string; chip: string; button: string; glow: string };
}

const SLIDES: Slide[] = [
  {
    eyebrow: "1688 · Taobao · Tmall · AliExpress",
    title: "Buy from China. Pay in cedis.",
    body: "Paste any product link and see the full price in GHS before you pay.",
    cta: "Find a product",
    href: "/search?mode=text",
    icon: ShoppingBag,
    theme: {
      bg: "bg-[linear-gradient(135deg,#f7c331_0%,#e9a800_55%,#d18f00_100%)]",
      text: "text-ink",
      muted: "text-ink/75",
      chip: "bg-ink/10 text-ink",
      button: "bg-ink text-white",
      glow: "bg-white/30",
    },
  },
  {
    eyebrow: "Air · Sea · Door to door",
    title: "Ship anything to Ghana",
    body: "From anywhere in the world. Get a price range in seconds, no sign-up.",
    cta: "Calculate shipping",
    href: "/ship",
    icon: Plane,
    theme: {
      bg: "bg-[linear-gradient(135deg,#2a2a2a_0%,#161616_60%,#000_100%)]",
      text: "text-white",
      muted: "text-white/75",
      chip: "bg-kente-gold/20 text-kente-gold",
      button: "bg-kente-gold text-ink",
      glow: "bg-kente-gold/25",
    },
  },
  {
    eyebrow: "Mobile Money · Visa · Mastercard",
    title: "Pay the way you already pay",
    body: "MoMo or card through Paystack. No dollar card, no Alipay, no stress.",
    cta: "Start shopping",
    href: "/search?mode=text",
    icon: Wallet,
    theme: {
      bg: "bg-[linear-gradient(135deg,#0b8a5c_0%,#00704a_55%,#00553a_100%)]",
      text: "text-white",
      muted: "text-white/80",
      chip: "bg-white/15 text-white",
      button: "bg-white text-ink",
      glow: "bg-kente-gold/30",
    },
  },
  {
    eyebrow: "WhatsApp updates at every step",
    title: "Track it from factory to your door",
    body: "Bought, shipped, cleared, ready: you always know where your order is.",
    cta: "My orders",
    href: "/orders",
    icon: PackageCheck,
    theme: {
      bg: "bg-[linear-gradient(135deg,#e0213f_0%,#c8102e_55%,#9c0a22_100%)]",
      text: "text-white",
      muted: "text-white/80",
      chip: "bg-white/15 text-white",
      button: "bg-white text-ink",
      glow: "bg-kente-gold/30",
    },
  },
  {
    eyebrow: "Customs · Duty · Freight",
    title: `Questions? Ask ${BRAND.assistantName}`,
    body: "Clear answers on duty, prohibited items and paying suppliers, any time.",
    cta: "Ask a question",
    href: "/ask",
    icon: MessageCircleQuestion,
    theme: {
      bg: "bg-[linear-gradient(135deg,#fff3cf_0%,#ffe7a3_100%)]",
      text: "text-ink",
      muted: "text-ink/75",
      chip: "bg-kente-red/10 text-kente-red",
      button: "bg-ink text-white",
      glow: "bg-kente-gold/40",
    },
  },
];

/** Slider 1: full-width promo banners for FaBra's main services. */
export function HeroSlider() {
  return (
    <Slider label="What FaBra does" slideClassName="w-full" dots autoplayMs={5500}>
      {SLIDES.map((s) => {
        const Icon = s.icon;
        return (
          <Link
            key={s.title}
            href={s.href}
            className={cn("group relative flex min-h-48 overflow-hidden rounded-xl p-5 shadow-sm", s.theme.bg, s.theme.text)}
          >
            {/* Decoration: soft glow, kente-style stripes and a large icon. */}
            <span aria-hidden className={cn("absolute -right-10 -top-12 size-48 rounded-full blur-2xl", s.theme.glow)} />
            <span
              aria-hidden
              className="absolute -bottom-6 -right-6 h-24 w-40 rotate-[-18deg] opacity-25 [background:repeating-linear-gradient(90deg,#c8102e_0_10px,#e9a800_10px_20px,#00704a_20px_30px,#161616_30px_34px)]"
            />
            <span aria-hidden className="absolute bottom-5 right-5 grid size-20 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-sm sm:size-24">
              <Icon className="size-10 sm:size-12" strokeWidth={1.75} />
            </span>

            <span className="relative flex max-w-[75%] flex-col gap-2 sm:max-w-[65%]">
              <span className={cn("w-fit rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide", s.theme.chip)}>
                {s.eyebrow}
              </span>
              <span className="font-display text-2xl font-bold leading-tight tracking-[-0.02em] sm:text-3xl">{s.title}</span>
              <span className={cn("text-sm sm:text-base", s.theme.muted)}>{s.body}</span>
              <span className={cn("mt-1 inline-flex w-fit items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition-transform group-hover:translate-x-0.5", s.theme.button)}>
                {s.cta} <ArrowRight className="size-4" aria-hidden />
              </span>
            </span>
          </Link>
        );
      })}
    </Slider>
  );
}
