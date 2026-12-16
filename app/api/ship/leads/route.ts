import { getCurrentUser } from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/http";
import { ImageError, MAX_UPLOAD_BYTES } from "@/lib/images/sanitize";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/rate-limit";
import { createLead, LeadError, leadLabel, MAX_LEAD_PHOTOS } from "@/lib/shipping/leads";

/** "Get a firm quote" (public). Multipart so photos can come along. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden" }, { status: 403 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!(await rateLimit(`lead:${ip}`, 10, 3600)).ok) return Response.json({ error: "Too many requests. Please try again later." }, { status: 429 });
  const form = await request.formData().catch(() => null);
  if (!form) return Response.json({ error: "Invalid form" }, { status: 400 });
  const files = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > MAX_LEAD_PHOTOS) return Response.json({ error: `Add up to ${MAX_LEAD_PHOTOS} photos.` }, { status: 400 });
  if (files.some((f) => f.size > MAX_UPLOAD_BYTES)) return Response.json({ error: "Each photo must be under 8 MB." }, { status: 413 });
  const text = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" && v.trim() ? v : undefined;
  };
  try {
    const user = await getCurrentUser();
    const { leadId } = await createLead(
      { shareId: text("shareId"), contactName: text("contactName") ?? "", whatsappPhone: text("whatsappPhone") ?? "", pickupAddress: text("pickupAddress"), preferredDate: text("preferredDate"), notes: text("notes") },
      user?.id ?? null,
      await Promise.all(files.map(async (f) => Buffer.from(await f.arrayBuffer()))),
    );
    return Response.json({ lead: leadLabel(leadId) });
  } catch (err) {
    if (err instanceof LeadError || err instanceof ImageError) return Response.json({ error: err.message }, { status: 400 });
    logger.error({ err: (err as Error).message }, "lead failed");
    return Response.json({ error: "We couldn't send that. Please try again." }, { status: 500 });
  }
}
