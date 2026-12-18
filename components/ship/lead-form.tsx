"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** "Get a firm quote": contact details, pickup address, date, notes and up to 4 photos. */
export function LeadForm({ shareId }: { shareId?: string }) {
  const [state, setState] = useState<{ status: "idle" | "sending" | "done" | "error"; message?: string }>({ status: "idle" });

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState({ status: "sending" });
    const form = new FormData(e.currentTarget);
    if (shareId) form.set("shareId", shareId);
    const res = await fetch("/api/ship/leads", { method: "POST", body: form }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { lead?: string; error?: string } | null;
    if (res?.ok && body?.lead) setState({ status: "done", message: body.lead });
    else setState({ status: "error", message: body?.error ?? "We couldn't send that. Please try again." });
  }

  if (state.status === "done") {
    return (
      <p role="status" className="rounded-xl bg-secondary p-3">
        Thanks! Your request {state.message} is in. We&apos;ll message you on WhatsApp with a firm price, usually within one working day.
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block space-y-1">
        <span className="text-sm font-medium">Your name</span>
        <Input name="contactName" required minLength={2} maxLength={80} autoComplete="name" />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-medium">WhatsApp number</span>
        <Input name="whatsappPhone" required inputMode="tel" autoComplete="tel" placeholder="024 123 4567 or +44 7700 900123" />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-medium">Pickup address (optional)</span>
        <Input name="pickupAddress" maxLength={300} />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-medium">Preferred pickup date (optional)</span>
        <Input name="preferredDate" type="date" />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-medium">Anything else we should know? (optional)</span>
        <textarea name="notes" maxLength={1000} rows={3} className="w-full rounded-xl border border-input bg-white p-3 text-base" />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-medium">Photos of the goods (optional, up to 4)</span>
        <input name="photos" type="file" accept="image/*" multiple className="block w-full text-sm" />
      </label>
      <p className="text-xs text-muted-foreground">We&apos;ll contact you on this WhatsApp number about this shipment only.</p>
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={state.status === "sending"}>
        {state.status === "sending" ? "Sending…" : "Send my request"}
      </Button>
    </form>
  );
}
