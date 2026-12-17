import { Backpack, Blocks, CookingPot, Footprints, Headphones, Plug, Scissors, Shirt, ShoppingBag, Smartphone, Sparkles, Watch, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Slider } from "./slider";

interface Category {
  label: string;
  query: string;
  icon: LucideIcon;
  /** Tile background + icon colour. */
  tone: string;
}

const CATEGORIES: Category[] = [
  { label: "Fashion", query: "clothing", icon: Shirt, tone: "bg-[#fde7c2] text-[#9a6400]" },
  { label: "Shoes", query: "shoes", icon: Footprints, tone: "bg-[#e3efe9] text-kente-green" },
  { label: "Hair & beauty", query: "wig", icon: Sparkles, tone: "bg-[#fbe0e4] text-kente-red" },
  { label: "Phones", query: "phone case", icon: Smartphone, tone: "bg-[#e6e6e6] text-ink" },
  { label: "Audio", query: "earbuds", icon: Headphones, tone: "bg-[#fde7c2] text-[#9a6400]" },
  { label: "Watches", query: "smart watch", icon: Watch, tone: "bg-[#e3efe9] text-kente-green" },
  { label: "Kitchen", query: "kitchen", icon: CookingPot, tone: "bg-[#fbe0e4] text-kente-red" },
  { label: "Electronics", query: "charger", icon: Plug, tone: "bg-[#e6e6e6] text-ink" },
  { label: "Handbags", query: "handbag", icon: ShoppingBag, tone: "bg-[#fde7c2] text-[#9a6400]" },
  { label: "Backpacks", query: "backpack", icon: Backpack, tone: "bg-[#e3efe9] text-kente-green" },
  { label: "Fabric", query: "wax print fabric", icon: Scissors, tone: "bg-[#fbe0e4] text-kente-red" },
  { label: "Toys", query: "toys", icon: Blocks, tone: "bg-[#e6e6e6] text-ink" },
];

/** Slider 2: shop-by-category tiles. Each opens a catalogue search. */
export function CategorySlider() {
  return (
    <section aria-labelledby="home-categories" className="space-y-3">
      <SectionHeading id="home-categories" title="Shop by category" href="/search?mode=text" />
      <Slider label="Shop by category" slideClassName="w-[5.5rem]">
        {CATEGORIES.map((c) => {
          const Icon = c.icon;
          return (
            <Link key={c.label} href={`/search?q=${encodeURIComponent(c.query)}`} className="group flex flex-col items-center gap-1.5 text-center">
              <span className={`grid size-16 place-items-center rounded-2xl shadow-sm ring-1 ring-black/5 transition-transform group-hover:-translate-y-0.5 ${c.tone}`}>
                <Icon className="size-7" strokeWidth={1.75} aria-hidden />
              </span>
              <span className="text-xs font-medium leading-tight">{c.label}</span>
            </Link>
          );
        })}
      </Slider>
    </section>
  );
}

export function SectionHeading({ id, title, href, linkLabel = "See all" }: { id: string; title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="flex items-end justify-between gap-2">
      <h2 id={id} className="text-xl font-bold">
        {title}
      </h2>
      {href ? (
        <Link href={href} className="text-sm font-semibold underline-offset-4 hover:underline">
          {linkLabel}
        </Link>
      ) : null}
    </div>
  );
}
