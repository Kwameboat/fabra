import "server-only";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { getCurrentUser } from "@/lib/auth/session";

export const ANON_COOKIE = "fabra_anon";

/** Who is chatting: the signed-in user, or a guest identified by a random httpOnly cookie. */
export async function chatVisitor(opts: { create: boolean }): Promise<{ userId: string | null; anonId: string | null }> {
  const user = await getCurrentUser();
  const store = await cookies();
  let anonId = store.get(ANON_COOKIE)?.value ?? null;
  if (anonId && !/^[0-9a-f-]{36}$/.test(anonId)) anonId = null;
  if (!anonId && opts.create) {
    anonId = randomUUID();
    store.set(ANON_COOKIE, anonId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  }
  return { userId: user?.id ?? null, anonId };
}
