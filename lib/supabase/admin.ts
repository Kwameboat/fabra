import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

/** Service-role client for admin Auth calls. Never expose to the browser. Null when no key is set. */
export function createSupabaseAdminClient() {
  const e = env();
  if (!e.SUPABASE_SERVICE_ROLE_KEY) return null;
  return createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}
