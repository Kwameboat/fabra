import Link from "next/link";
import { Slider } from "./slider";

interface Category {
  label: string;
  query: string;
  /** Photo key in /public/home (cat-<key>-{192,320}.webp, square). */
  image: string;
}

const CATEGORIES: Category[] = [
  { label: "Fashion", query: "clothing", image: "fashion" },
  { label: "Shoes", query: "shoes", image: "shoes" },
  { label: "Hair & beauty", query: "wig", image: "beauty" },
  { label: "Phones", query: "phone case", image: "phones" },
  { label: "Audio", query: "earbuds", image: "audio" },
  { label: "Watches", query: "smart watch", image: "watches" },
  { label: "Kitchen", query: "kitchen", image: "kitchen" },
  { label: "Electronics", query: "charger", image: "electronics" },
  { label: "Handbags", query: "handbag", image: "handbags" },
  { label: "Backpacks", query: "backpack", image: "backpacks" },
  { label: "Fabric", query: "wax print fabric", image: "fabric" },
  { label: "Toys", query: "toys", image: "toys" },
];

/** Slider 2: shop-by-category photo tiles. Each opens a catalogue search. */
export function CategorySlider() {
  return (
    <section aria-labelledby="home-categories" className="space-y-3">
      <SectionHeading id="home-categories" title="Shop by category" href="/search?mode=text" />
      <Slider label="Shop by category" slideClassName="w-[5.75rem] sm:w-28 lg:w-32">
        {CATEGORIES.map((c) => (
          <Link key={c.label} href={`/search?q=${encodeURIComponent(c.query)}`} className="group flex flex-col items-center gap-2 text-center">
            <span className="relative block aspect-square w-full overflow-hidden rounded-[1.4rem] bg-white shadow-[var(--shadow-soft)] ring-1 ring-black/5">
              {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized static webp, no client JS */}
              <img
                src={`/home/cat-${c.image}-192.webp`}
                srcSet={`/home/cat-${c.image}-192.webp 192w, /home/cat-${c.image}-320.webp 320w`}
                sizes="(min-width: 1024px) 8rem, (min-width: 640px) 7rem, 6rem"
                alt=""
                loading="lazy"
                decoding="async"
                className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <span aria-hidden className="absolute inset-0 rounded-[1.4rem] ring-2 ring-inset ring-transparent transition-colors group-hover:ring-kente-gold" />
            </span>
            <span className="text-xs font-semibold leading-tight sm:text-sm">{c.label}</span>
          </Link>
        ))}
      </Slider>
    </section>
  );
}

export function SectionHeading({ id, title, href, linkLabel = "See all" }: { id: string; title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="flex items-end justify-between gap-2">
      <h2 id={id} className="text-[1.375rem] font-bold leading-tight">
        {title}
      </h2>
      {href ? (
        <Link href={href} className="rounded-full bg-white px-3 py-1.5 text-sm font-semibold ring-1 ring-border transition-colors hover:bg-secondary">
          {linkLabel}
        </Link>
      ) : null}
    </div>
  );
}
