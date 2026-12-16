"use client";

import { useEffect, useState } from "react";
import { formatRemaining } from "@/lib/quotes/time";

export function ExpiryCountdown({ expiresAt }: { expiresAt: string }) {
  const target = new Date(expiresAt);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  const remaining = formatRemaining(target, now);
  return <span suppressHydrationWarning>{remaining === "expired" ? "This quote has expired" : `Valid for ${remaining}`}</span>;
}
