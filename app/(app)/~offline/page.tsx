import { WifiOff } from "lucide-react";

export const metadata = { title: "You're offline" };

export default function OfflinePage() {
  return (
    <section className="flex flex-col items-center gap-3 py-16 text-center">
      <WifiOff className="size-10" aria-hidden />
      <h1 className="text-3xl font-bold">You&apos;re offline</h1>
      <p className="max-w-sm text-muted-foreground">
        Check your data or Wi-Fi and try again. Pages you opened before still work.
      </p>
    </section>
  );
}
