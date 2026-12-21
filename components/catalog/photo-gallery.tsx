"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Product photo gallery: swipe on phones, and on computers drag with the mouse, use the arrow
 * buttons, the dots or the keyboard arrows. Photos snap into place one at a time.
 */
export function PhotoGallery({ images, alt }: { images: string[]; alt: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  /** Whether the photos overflow the row (on wide screens a few photos may all fit). */
  const [overflows, setOverflows] = useState(false);
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null);

  const slides = () => Array.from(track.current?.children ?? []) as HTMLElement[];

  const goTo = useCallback((i: number) => {
    const el = track.current;
    const items = Array.from(el?.children ?? []) as HTMLElement[];
    const target = items[Math.max(0, Math.min(items.length - 1, i))];
    if (el && target) el.scrollTo({ left: target.offsetLeft - items[0]!.offsetLeft, behavior: "smooth" });
  }, []);

  /** The photo nearest the left edge (the last one once scrolled to the end). */
  const nearestIndex = () => {
    const el = track.current;
    const items = slides();
    if (!el || !items.length) return 0;
    if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 4) return items.length - 1;
    const start = items[0]!.offsetLeft;
    let best = 0;
    items.forEach((s, i) => {
      if (Math.abs(s.offsetLeft - start - el.scrollLeft) < Math.abs(items[best]!.offsetLeft - start - el.scrollLeft))
        best = i;
    });
    return best;
  };
  const onScroll = () => setIndex(nearestIndex());

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () => setOverflows(el.scrollWidth > el.clientWidth + 4);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Mouse drag (touch and trackpads already scroll natively).
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || !track.current) return;
    drag.current = { x: e.clientX, left: track.current.scrollLeft, moved: false };
    track.current.style.scrollSnapType = "none";
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !track.current) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 4) d.moved = true;
    track.current.scrollLeft = d.left - dx;
  };
  const endDrag = () => {
    const d = drag.current;
    const el = track.current;
    if (!d || !el) return;
    drag.current = null;
    const restoreSnap = () => (el.style.scrollSnapType = "");
    if (!d.moved) return restoreSnap();
    // Settle on the nearest photo; a short drag still moves one photo in its direction.
    // Snapping comes back after the glide, or it would jump back before the glide starts.
    const dx = el.scrollLeft - d.left;
    let target = nearestIndex();
    if (target === index && Math.abs(dx) > 40) target = index + Math.sign(dx);
    goTo(target);
    window.setTimeout(restoreSnap, 450);
  };

  const many = images.length > 1 && overflows;

  return (
    <div className="space-y-2">
      <div className="group relative">
        <div
          ref={track}
          onScroll={onScroll}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerLeave={endDrag}
          onKeyDown={(e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            e.preventDefault();
            goTo(e.key === "ArrowRight" ? index + 1 : index - 1);
          }}
          tabIndex={many ? 0 : undefined}
          role={many ? "region" : undefined}
          aria-roledescription={many ? "carousel" : undefined}
          aria-label={many ? `${images.length} product photos` : undefined}
          className={`-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto overscroll-x-contain px-4 pb-1 outline-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${many ? "cursor-grab active:cursor-grabbing" : ""}`}
        >
          {images.map((src, i) => (
            // eslint-disable-next-line @next/next/no-img-element -- marketplace CDN images (via /api/img)
            <img
              key={src}
              src={src}
              alt={i === 0 ? alt : `${alt}, photo ${i + 1}`}
              loading={i === 0 ? "eager" : "lazy"}
              draggable={false}
              className="aspect-square w-[86%] shrink-0 snap-start select-none rounded-[1.5rem] bg-white object-cover shadow-[var(--shadow-soft)] ring-1 ring-border/60 sm:w-80"
            />
          ))}
        </div>

        {many ? (
          <>
            <ArrowButton side="left" disabled={index === 0} onClick={() => goTo(index - 1)} />
            <ArrowButton side="right" disabled={index >= images.length - 1} onClick={() => goTo(index + 1)} />
          </>
        ) : null}
      </div>

      {many ? (
        <div className="flex flex-col items-center gap-1.5">
          <div className="flex max-w-full flex-wrap justify-center gap-1.5">
            {images.map((src, i) => (
              <button
                key={src}
                type="button"
                aria-label={`Show photo ${i + 1}`}
                aria-current={i === index ? "true" : undefined}
                onClick={() => goTo(i)}
                className={`h-2 rounded-full transition-all ${i === index ? "w-5 bg-ink" : "w-2 bg-ink/25 hover:bg-ink/45"}`}
              />
            ))}
          </div>
          <p className="text-xs font-medium text-muted-foreground" aria-live="polite">
            Photo {index + 1} of {images.length} · swipe or use the arrows
          </p>
        </div>
      ) : null}
    </div>
  );
}

function ArrowButton({ side, disabled, onClick }: { side: "left" | "right"; disabled: boolean; onClick: () => void }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      aria-label={side === "left" ? "Previous photo" : "Next photo"}
      onClick={onClick}
      disabled={disabled}
      className={`absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/95 text-ink shadow-[var(--shadow-lift)] ring-1 ring-black/5 transition-opacity hover:bg-white disabled:pointer-events-none disabled:opacity-0 ${side === "left" ? "left-1 sm:left-2" : "right-1 sm:right-2"}`}
    >
      <Icon className="size-6" aria-hidden />
    </button>
  );
}
