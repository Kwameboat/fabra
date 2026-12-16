"use client";

import { Camera, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

/** Upload a photo (re-encoded server-side, metadata stripped), then show look-alike products. */
export function PhotoSearch() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <label htmlFor="photo-search" className="flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-md border-2 border-dashed border-input bg-white font-semibold">
        {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Camera className="size-5" aria-hidden />}
        {busy ? "Searching…" : "Take or choose a photo"}
      </label>
      <input
        id="photo-search"
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        disabled={busy}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          setBusy(true);
          setError(null);
          const form = new FormData();
          form.set("photo", file);
          try {
            const res = await fetch("/api/chat/upload", { method: "POST", body: form });
            const data = (await res.json()) as { imagePath?: string; error?: string };
            if (!res.ok || !data.imagePath) setError(data.error ?? "Couldn't use that photo.");
            else router.push(`/search?mode=photo&photo=${encodeURIComponent(data.imagePath)}`);
          } catch {
            setError("Couldn't upload that photo. Check your connection.");
          } finally {
            setBusy(false);
          }
        }}
      />
      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
