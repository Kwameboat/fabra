import { after } from "next/server";
import { publish } from "@/lib/jobs";
import { handleWhatsAppWebhook, verifySubscription } from "@/lib/whatsapp/webhook";

/** WhatsApp Cloud API webhook. Callback URL and verify token are set in the Meta app dashboard. */
export function GET(request: Request) {
  const challenge = verifySubscription(new URL(request.url).searchParams);
  return challenge === null ? new Response("Forbidden", { status: 403 }) : new Response(challenge, { status: 200 });
}

export async function POST(request: Request) {
  const raw = await request.text();
  const { status, body, inboundIds = [] } = await handleWhatsAppWebhook(raw, request.headers.get("x-hub-signature-256"));
  // Answer after responding: Meta retries webhooks that are slow to return 200.
  if (inboundIds.length) after(async () => {
    for (const inboundId of inboundIds) await publish("whatsapp/message.received", { inboundId });
  });
  return Response.json(body, { status });
}

/** Inline jobs (no Inngest) answer within this request's after() window. */
export const maxDuration = 60;
