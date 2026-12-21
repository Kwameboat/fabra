"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/admin/action-form";
import { requireStaff } from "@/lib/auth/session";
import { confirmTotpSetup, disableTotp, startTotpSetup } from "@/lib/auth/totp";
import { rateLimit } from "@/lib/rate-limit";

const codeSchema = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code from the app");

export async function startSetupAction(): Promise<ActionState> {
  const user = await requireStaff();
  const started = await startTotpSetup(user.id, user.phone);
  revalidatePath("/admin/security");
  return started ? { ok: "Scan the QR code below, then type the code the app shows." } : { error: "Your authenticator is already on." };
}

async function withCode(fd: FormData, fn: (userId: string, code: string) => Promise<boolean>, ok: string): Promise<ActionState> {
  const user = await requireStaff();
  const parsed = codeSchema.safeParse(fd.get("code"));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const limit = await rateLimit(`totp-admin:${user.id}`, 10, 15 * 60);
  if (!limit.ok) return { error: "Too many tries. Wait 15 minutes and try again." };
  if (!(await fn(user.id, parsed.data))) return { error: "That code didn't match. Check the phone's time is set automatically and try the newest code." };
  revalidatePath("/admin/security");
  return { ok };
}

export async function confirmSetupAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return withCode(fd, confirmTotpSetup, "Authenticator is on. Next time, type its code on the login page.");
}

export async function disableAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return withCode(fd, disableTotp, "Authenticator removed. You'll sign in with WhatsApp codes only.");
}
