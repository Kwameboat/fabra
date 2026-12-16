import { handleElimWebhook } from "@/lib/partners/elim-webhook";

/** Elim order/payment webhooks. Register https://<app>/api/webhooks/elim in the Elim dashboard. */
export async function POST(request: Request) {
  const raw = await request.text();
  const { status, body } = await handleElimWebhook(raw, { signature: request.headers.get("x-elim-signature"), timestamp: request.headers.get("x-elim-timestamp") });
  return Response.json(body, { status });
}
