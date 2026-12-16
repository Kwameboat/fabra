"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { articleInput, draftArticleFromGap, saveArticle, setGapStatus, setTicketStatus } from "@/lib/admin/assistant";
import { AdminError } from "@/lib/admin/orders";
import { requireStaff } from "@/lib/auth/session";
import { logger } from "@/lib/logger";

interface ActionState {
  ok?: string;
  error?: string;
}

async function run(fn: (userId: string) => Promise<string | void>): Promise<ActionState> {
  const user = await requireStaff();
  try {
    const ok = (await fn(user.id)) ?? "Saved";
    revalidatePath("/admin", "layout");
    revalidatePath("/ask", "layout");
    return { ok };
  } catch (err) {
    if (err instanceof AdminError || err instanceof z.ZodError) return { error: err instanceof z.ZodError ? (err.issues[0]?.message ?? "Check the form") : err.message };
    logger.error({ err: (err as Error).message }, "assistant admin action failed");
    return { error: "Something went wrong. Please try again." };
  }
}

const uuid = z.string().uuid();

export async function saveArticleAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  let id: string | null = null;
  const result = await run(async (userId) => {
    const input = articleInput.parse({
      id: fd.get("id") || null,
      title: fd.get("title"),
      slug: fd.get("slug"),
      category: fd.get("category"),
      tags: fd.get("tags") ?? "",
      sourceUrls: fd.get("sourceUrls") ?? "",
      body: fd.get("body"),
      status: fd.get("status"),
      reviewBy: fd.get("reviewBy") ?? "",
      markReviewed: fd.get("markReviewed") === "on",
    });
    const isNew = !input.id;
    id = await saveArticle(input, userId);
    return isNew ? "Created" : input.status === "published" ? "Saved and re-indexed" : "Saved (draft: not used by the assistant)";
  });
  if (result.ok === "Created" && id) redirect(`/admin/assistant/articles/${id}`);
  return result;
}

export async function draftFromGapAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  let id: string | null = null;
  const result = await run(async (userId) => {
    id = await draftArticleFromGap(uuid.parse(fd.get("gapId")), userId);
    return "Draft created";
  });
  if (id) redirect(`/admin/assistant/articles/${id}`);
  return result;
}

export async function gapStatusAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    await setGapStatus(uuid.parse(fd.get("gapId")), z.enum(["resolved", "ignored"]).parse(fd.get("status")));
    return "Updated";
  });
}

export async function ticketStatusAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId) => {
    await setTicketStatus(uuid.parse(fd.get("ticketId")), z.enum(["open", "pending", "resolved"]).parse(fd.get("status")), userId);
    return "Updated";
  });
}
