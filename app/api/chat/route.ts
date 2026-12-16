import { z } from "zod";
import { chat, conversationMessages, ConversationNotFoundError } from "@/lib/ai/agent";
import { ChatLimitError } from "@/lib/ai/limits";
import { chatVisitor } from "@/lib/ai/visitor";
import { logger } from "@/lib/logger";
import { isSameOrigin } from "@/lib/http";

const bodySchema = z.object({
  conversationId: z.string().uuid().nullish(),
  text: z.string().max(4000).default(""),
  imagePath: z.string().regex(/^chat\/[\w-]+\/[\w-]+\.webp$/).nullish(),
  channel: z.enum(["app", "web"]).default("app"),
});

/** Send a message to the assistant. Returns the answer with its sources. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden" }, { status: 403 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || (!parsed.data.text.trim() && !parsed.data.imagePath)) return Response.json({ error: "Type a message." }, { status: 400 });
  const visitor = await chatVisitor({ create: true });
  // Photos can only be used by the visitor who uploaded them.
  if (parsed.data.imagePath && !parsed.data.imagePath.startsWith(`chat/${visitor.userId ?? visitor.anonId}/`)) return Response.json({ error: "Upload the photo again." }, { status: 400 });
  try {
    const out = await chat({ ...parsed.data, ...visitor });
    return Response.json(out);
  } catch (err) {
    if (err instanceof ChatLimitError) return Response.json({ error: err.message, code: err.code }, { status: 429 });
    if (err instanceof ConversationNotFoundError) return Response.json({ error: "This chat has ended. Start a new one.", code: "NO_CONVERSATION" }, { status: 404 });
    logger.error({ err: (err as Error).message }, "chat failed");
    return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}

/** Messages of one of the visitor's conversations. */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("conversationId");
  if (!id || !z.string().uuid().safeParse(id).success) return Response.json({ messages: [] });
  const messages = await conversationMessages(id, await chatVisitor({ create: false }));
  return messages ? Response.json({ messages }) : Response.json({ error: "Not found" }, { status: 404 });
}
