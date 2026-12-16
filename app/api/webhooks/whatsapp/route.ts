import { handleWhatsAppWebhook, verifySubscription } from "@/lib/whatsapp/webhook";

/** WhatsApp Cloud API webhook. Callback URL and verify token are set in the Meta app dashboard. */
export function GET(request: Request) {
  const challenge = verifySubscription(new URL(request.url).searchParams);
  return challenge === null ? new Response("Forbidden", { status: 403 }) : new Response(challenge, { status: 200 });
}

export async function POST(request: Request) {
  const raw = await request.text();
  const { status, body } = await handleWhatsAppWebhook(raw, request.headers.get("x-hub-signature-256"));
  return Response.json(body, { status });
}
