import "server-only";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, schema } from "@/lib/db";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type CurrentUser = typeof schema.users.$inferSelect;

/** The signed-in user's profile row, or null. Validates the JWT via Supabase. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (!sub) return null;
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, sub)).limit(1);
  if (!user || user.deletedAt) return null;
  return user;
}

export async function requireUser(next = "/"): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return user;
}

export async function requireStaff(): Promise<CurrentUser> {
  const user = await requireUser("/admin");
  if (user.role !== "staff" && user.role !== "admin") redirect("/");
  return user;
}
