import * as React from "react";
import { cn } from "@/lib/utils";

export function Input({ className, type = "text", ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      type={type}
      className={cn(
        "flex h-12 w-full rounded-xl border border-input bg-white px-3.5 text-base text-ink shadow-[inset_0_1px_2px_rgb(22_22_22/0.04)] transition-colors placeholder:text-muted-foreground/80 hover:border-ink/30 focus-visible:border-ink focus-visible:outline-3 focus-visible:outline-kente-gold/60 disabled:opacity-50 aria-invalid:border-destructive",
        className,
      )}
      {...props}
    />
  );
}
