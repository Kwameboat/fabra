import { z } from "zod";
import { ConversationNotFoundError, setConversationPhone } from "@/lib/ai/agent";
import { chatVisitor } from "@/lib/ai/visitor";
import { toE164 } from "@/lib/phone";
import { isSameOrigin } from "@/lib/http";

const schema = z.object({ conversationId: z.string().uuid(), phone: z.string().min(9).max(20) });

/** A guest shares their WhatsApp number to keep chatting past the guest limit. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  const phone = parsed.success ? toE164(parsed.data.phone) : null;
  if (!parsed.success || !phone) return Response.json({ error: "Enter a valid Ghana phone number." }, { status: 400 });
  const visitor = await chatVisitor({ create: false });
  if (!visitor.anonId) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    await setConversationPhone(parsed.data.conversationId, visitor.anonId, phone);
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof ConversationNotFoundError) return Response.json({ error: "Not found" }, { status: 404 });
    throw err;
  }
}
