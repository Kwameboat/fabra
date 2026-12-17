import { Camera, Link2, Search, Ship, MessageCircleQuestion } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { CategorySlider } from "@/components/home/category-slider";
import { HeroSlider } from "@/components/home/hero-slider";
import { TrendingSkeleton, TrendingSlider } from "@/components/home/trending-slider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { BRAND } from "@/lib/brand";

export default function HomePage() {
  return (
    <div className="space-y-6">
      <section className="space-y-2 pt-2">
        <h1 className="text-3xl font-bold leading-tight">{BRAND.tagline}</h1>
        <p className="text-muted-foreground">
          Paste a link from 1688, Taobao, Tmall, Pinduoduo or AliExpress. We quote it in cedis, buy it and bring it to Ghana.
        </p>
      </section>

      <HeroSlider />

      <Card className="space-y-3">
        <form action="/search" method="get" className="space-y-3">
          <label htmlFor="link" className="flex items-center gap-2 font-display text-lg font-bold">
            <Link2 className="size-5" aria-hidden /> Paste a product link
          </label>
          <Input id="link" name="url" inputMode="url" placeholder="https://detail.1688.com/offer/…" autoComplete="off" />
          <Button type="submit" className="w-full" size="lg">
            Get my price in GHS
          </Button>
        </form>
        <div className="grid grid-cols-2 gap-3">
          <Link href="/search?mode=photo" className="flex min-h-12 items-center justify-center gap-2 rounded-md border border-input bg-white font-semibold">
            <Camera className="size-5" aria-hidden /> Search by photo
          </Link>
          <Link href="/search?mode=text" className="flex min-h-12 items-center justify-center gap-2 rounded-md border border-input bg-white font-semibold">
            <Search className="size-5" aria-hidden /> Type what you want
          </Link>
        </div>
      </Card>

      <CategorySlider />

      <Suspense fallback={<TrendingSkeleton />}>
        <TrendingSlider />
      </Suspense>

      <div className="grid gap-3 sm:grid-cols-2">
        <Link href="/ship" className="block">
          <Card className="flex h-full items-start gap-3 hover:border-ink">
            <Ship className="mt-0.5 size-6 shrink-0" aria-hidden />
            <span>
              <span className="block font-display font-bold">Shipping calculator</span>
              <span className="text-sm text-muted-foreground">Ship anything from anywhere to Ghana. Get a price range in seconds.</span>
            </span>
          </Card>
        </Link>
        <Link href="/ask" className="block">
          <Card className="flex h-full items-start gap-3 hover:border-ink">
            <MessageCircleQuestion className="mt-0.5 size-6 shrink-0" aria-hidden />
            <span>
              <span className="block font-display font-bold">Ask {BRAND.assistantName}</span>
              <span className="text-sm text-muted-foreground">Customs, duty, freight, paying suppliers: ask anything.</span>
            </span>
          </Card>
        </Link>
      </div>

      <p className="text-center text-xs text-muted-foreground">{BRAND.meaning}</p>
    </div>
  );
}
