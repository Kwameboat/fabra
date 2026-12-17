"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { devToolsEnabled } from "@/lib/env";
import { publish } from "@/lib/jobs";
import { toE164 } from "@/lib/phone";
import { recordInbound } from "@/lib/whatsapp/inbound";

/** Dev only: pretend a customer wrote to the FaBraH WhatsApp number (same path as the real webhook). */
export async function simulateInbound(fd: FormData) {
  if (!devToolsEnabled()) throw new Error("Not available");
  const phone = toE164(String(fd.get("phone") ?? ""));
  const text = String(fd.get("text") ?? "").trim().slice(0, 4000);
  if (!phone || !text) return;
  const [id] = await recordInbound([{ waMessageId: `wamid.dev.${randomUUID()}`, fromPhone: phone, type: "text", text, mediaId: null }]);
  if (id) await publish("whatsapp/message.received", { inboundId: id });
  revalidatePath("/dev/inbox");
}
