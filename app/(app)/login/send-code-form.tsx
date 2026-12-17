"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendCode, type FormState } from "./actions";

export function SendCodeForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(sendCode, {});
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <div className="space-y-2">
        <Label htmlFor="phone">Phone number</Label>
        <Input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="024 123 4567" required aria-invalid={!!state.error} />
        <p className="text-xs text-muted-foreground">We&apos;ll send a 6-digit code to this number on WhatsApp.</p>
      </div>
      <label className="flex min-h-11 items-start gap-3 text-sm">
        <input type="checkbox" name="consent" required className="mt-1 size-5 accent-ink" />
        <span>
          I agree to the <Link href="/terms" className="underline">Terms</Link> and{" "}
          <Link href="/privacy" className="underline">Privacy Policy</Link>, and to FaBraH storing my phone number to manage my orders.
        </span>
      </label>
      {state.error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? "Sending…" : "Send my code"}
      </Button>
    </form>
  );
}
