"use client";

import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { Children, useCallback, useEffect, useRef, useState, type ReactNode } from "react";

interface SliderProps {
  /** Accessible name of the carousel, e.g. "Featured offers". */
  label: string;
  children: ReactNode;
  /** Classes for each slide's wrapper (sets the slide width). */
  slideClassName?: string;
  /** Show page dots under the track (for full-width slides). */
  dots?: boolean;
  /** Advance every N ms while visible; paused on hover, focus, touch and for reduced motion. */
  autoplayMs?: number;
  className?: string;
  /** Extra classes for the scrolling track (e.g. to stop the edge-to-edge bleed on wide screens). */
  trackClassName?: string;
}

/**
 * Lightweight swipeable carousel: native scroll-snap does the swiping (no gesture library), this
 * component only adds arrows, dots and optional autoplay. Works without JavaScript as a plain
 * horizontally scrollable row.
 */
export function Slider({ label, children, slideClassName, dots = false, autoplayMs, className, trackClassName }: SliderProps) {
  const slides = Children.toArray(children);
  const trackRef = useRef<HTMLUListElement>(null);
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  useEffect(() => {
    indexRef.current = index;
  }, [index]);
  const [edges, setEdges] = useState({ start: true, end: slides.length <= 1 });
  const [playing, setPlaying] = useState(Boolean(autoplayMs));
  const [held, setHeld] = useState(false);

  const slideEls = () => Array.from(trackRef.current?.children ?? []) as HTMLElement[];

  const onScroll = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const els = Array.from(track.children) as HTMLElement[];
    let best = 0;
    let bestDist = Infinity;
    els.forEach((el, i) => {
      const d = Math.abs(el.offsetLeft - track.offsetLeft - track.scrollLeft);
      if (d < bestDist) [best, bestDist] = [i, d];
    });
    setIndex(best);
    setEdges({ start: track.scrollLeft <= 4, end: track.scrollLeft + track.clientWidth >= track.scrollWidth - 4 });
  }, []);

  const goTo = useCallback((i: number) => {
    const track = trackRef.current;
    const el = (Array.from(track?.children ?? []) as HTMLElement[])[i];
    if (track && el) track.scrollTo({ left: el.offsetLeft - track.offsetLeft, behavior: "smooth" });
  }, []);

  const page = (dir: 1 | -1) => {
    const track = trackRef.current;
    if (!track) return;
    if (dots) return goTo(Math.max(0, Math.min(slides.length - 1, index + dir)));
    track.scrollBy({ left: dir * track.clientWidth * 0.85, behavior: "smooth" });
  };

  useEffect(() => {
    onScroll();
    if (autoplayMs && window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPlaying(false);
  }, [onScroll, autoplayMs]);

  useEffect(() => {
    if (!autoplayMs || !playing || held) return;
    const t = window.setInterval(() => {
      if (document.hidden) return;
      goTo((indexRef.current + 1) % slideEls().length);
    }, autoplayMs);
    return () => window.clearInterval(t);
  }, [autoplayMs, playing, held, goTo]);

  const hold = () => setHeld(true);
  const release = () => setHeld(false);

  return (
    <div
      className={cn("relative", className)}
      role="region"
      aria-roledescription="carousel"
      aria-label={label}
      onPointerEnter={hold}
      onPointerLeave={release}
      onFocus={hold}
      onBlur={release}
      onTouchStart={hold}
    >
      <ul
        ref={trackRef}
        onScroll={onScroll}
        className={cn(
          "-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          trackClassName,
        )}
        aria-live={playing && !held ? "off" : "polite"}
      >
        {slides.map((slide, i) => (
          <li
            key={i}
            className={cn("shrink-0 snap-start", slideClassName)}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${slides.length}`}
          >
            {slide}
          </li>
        ))}
      </ul>

      {slides.length > 1 ? (
        <>
          <ArrowButton side="left" hidden={edges.start} onClick={() => page(-1)} label="Previous" />
          <ArrowButton side="right" hidden={edges.end} onClick={() => page(1)} label="Next" />
        </>
      ) : null}

      {dots && slides.length > 1 ? (
        <div className="mt-3 flex items-center justify-center gap-1">
          {autoplayMs ? (
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="mr-1 grid size-8 place-items-center rounded-full text-muted-foreground hover:text-ink"
              aria-label={playing ? "Pause slides" : "Play slides"}
            >
              {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
            </button>
          ) : null}
          {slides.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => goTo(i)}
              aria-label={`Go to slide ${i + 1}`}
              aria-current={i === index ? "true" : undefined}
              className="grid h-8 min-w-6 place-items-center"
            >
              <span
                className={cn(
                  "block h-2 rounded-full transition-all duration-300",
                  i === index ? "w-6 bg-ink" : "w-2 bg-ink/25",
                )}
              />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Plain class joiner: tailwind-merge (via cn) would add ~9 KB gz to the home page's JS budget. */
function cn(...classes: (string | false | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

function ArrowButton({ side, hidden, onClick, label }: { side: "left" | "right"; hidden: boolean; onClick: () => void; label: string }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      tabIndex={hidden ? -1 : 0}
      aria-hidden={hidden || undefined}
      className={cn(
        "absolute top-1/2 z-10 hidden size-10 -translate-y-1/2 place-items-center rounded-full border bg-white/95 shadow-md transition-opacity hover:bg-white sm:grid",
        side === "left" ? "-left-3" : "-right-3",
        hidden && "pointer-events-none opacity-0",
      )}
    >
      <Icon className="size-5" aria-hidden />
    </button>
  );
}
