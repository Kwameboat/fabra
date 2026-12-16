import { z } from "zod";
import { ConversationNotFoundError, rateMessage } from "@/lib/ai/agent";
import { chatVisitor } from "@/lib/ai/visitor";
import { isSameOrigin } from "@/lib/http";

const schema = z.object({ messageId: z.string().uuid(), rating: z.union([z.literal(1), z.literal(-1)]), comment: z.string().max(1000).nullish() });

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid feedback" }, { status: 400 });
  try {
    await rateMessage(parsed.data.messageId, parsed.data.rating, parsed.data.comment ?? null, await chatVisitor({ create: false }));
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof ConversationNotFoundError) return Response.json({ error: "Not found" }, { status: 404 });
    throw err;
  }
}
