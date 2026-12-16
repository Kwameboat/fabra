import { randomUUID } from "node:crypto";
import { chatVisitor } from "@/lib/ai/visitor";
import { ImageError, MAX_UPLOAD_BYTES, sanitizeImage } from "@/lib/images/sanitize";
import { rateLimit } from "@/lib/rate-limit";
import { getStorage } from "@/lib/storage";
import { isSameOrigin } from "@/lib/http";

/** Photo for search: re-encoded (metadata stripped) and stored privately; returns its path. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden" }, { status: 403 });
  const visitor = await chatVisitor({ create: true });
  const owner = visitor.userId ?? visitor.anonId!;
  if (!(await rateLimit(`chat-upload:${owner}`, 20, 3600)).ok) return Response.json({ error: "Too many photos. Try again later." }, { status: 429 });
  const form = await request.formData().catch(() => null);
  const file = form?.get("photo");
  if (!(file instanceof File) || file.size === 0) return Response.json({ error: "Choose a photo." }, { status: 400 });
  if (file.size > MAX_UPLOAD_BYTES) return Response.json({ error: "That photo is too big (max 8 MB)." }, { status: 413 });
  try {
    const img = await sanitizeImage(Buffer.from(await file.arrayBuffer()), 1280);
    const imagePath = `chat/${owner}/${randomUUID()}.webp`;
    await getStorage().upload("search-images", imagePath, img.bytes, img.contentType);
    return Response.json({ imagePath });
  } catch (err) {
    if (err instanceof ImageError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
