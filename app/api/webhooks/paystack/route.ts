import { handlePaystackWebhook } from "@/lib/payments/webhook";

/** Paystack webhook endpoint. Set this URL in the Paystack dashboard (Settings → API Keys & Webhooks). */
export async function POST(request: Request) {
  const raw = await request.text();
  const { status, body } = await handlePaystackWebhook(raw, request.headers.get("x-paystack-signature"));
  return Response.json(body, { status });
}
