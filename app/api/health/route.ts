import { readdir } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

type Check = { name: string; ok: boolean; detail: string; fix?: string };

/**
 * Plain-language setup check for a fresh deploy: open /api/health on a phone and it says which
 * setting or step is missing. Never prints secret values, only whether they are set.
 */
export async function GET() {
  const checks: Check[] = [];
  let e: ReturnType<typeof env> | undefined;
  try {
    e = env();
    checks.push({ name: "Settings", ok: true, detail: "All environment variables are valid." });
  } catch (err) {
    checks.push({
      name: "Settings",
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
      fix: "Fix the named variable in Coolify > app > Environment Variables, then Redeploy.",
    });
  }

  const set = (k: string) => Boolean(process.env[k]);
  for (const k of ["DATABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "APP_URL", "RECEIPT_LINK_SECRET"]) {
    checks.push({ name: k, ok: set(k), detail: set(k) ? "set" : "missing", fix: set(k) ? undefined : `Add ${k} in Coolify > app > Environment Variables, then Redeploy.` });
  }

  const dbUrl = process.env.DATABASE_URL;
  if (dbUrl) {
    let host = "?";
    try {
      host = new URL(dbUrl).hostname;
    } catch {
      /* reported below */
    }
    const sql = postgres(dbUrl, { prepare: false, max: 1, connect_timeout: 5, idle_timeout: 1, onnotice: () => {} });
    let connected = false;
    try {
      await sql`select 1`;
      connected = true;
      checks.push({ name: "Database connection", ok: true, detail: `Connected to ${host}.` });

      let expected: number | undefined;
      try {
        expected = (await readdir(path.join(process.cwd(), "supabase", "migrations"))).filter((f) => /^\d+_.+\.sql$/.test(f)).length;
      } catch {
        /* folder not shipped: skip the count */
      }
      const count = async (table: string) => {
        const [{ exists }] = await sql<{ exists: boolean }[]>`select to_regclass(${table}) is not null as exists`;
        if (!exists) return 0;
        const [{ n }] = await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${table}`);
        return n;
      };
      const applied = await count("supabase_migrations.schema_migrations");
      const tablesOk = expected === undefined ? applied > 0 : applied >= expected;
      checks.push({
        name: "Database tables",
        ok: tablesOk,
        detail: expected === undefined ? `${applied} migration(s) applied.` : `${applied} of ${expected} migrations applied.`,
        fix: tablesOk ? undefined : "Coolify > app > Terminal > Connect, type: pnpm db:deploy && pnpm db:seed",
      });

      if (applied > 0) {
        const cards = await count("public.rate_cards");
        checks.push({
          name: "Starting data",
          ok: cards > 0,
          detail: `${cards} shipping rate card(s).`,
          fix: cards > 0 ? undefined : "Coolify > app > Terminal > Connect, type: pnpm db:seed",
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (connected) {
        checks.push({ name: "Database tables", ok: false, detail: msg, fix: "Coolify > app > Terminal > Connect, type: pnpm db:deploy && pnpm db:seed" });
      } else checks.push({
        name: "Database connection",
        ok: false,
        detail: `Cannot connect to ${host}: ${msg.replace(dbUrl, "[DATABASE_URL]")}`,
        fix: /password/i.test(msg)
          ? "The password in DATABASE_URL is wrong. Copy SERVICE_PASSWORD_POSTGRES from the Supabase service again."
          : "Check the Supabase service is Running (healthy) and that DATABASE_URL uses supabase-db-<service id> as host, port 5432.",
      });
    } finally {
      await sql.end({ timeout: 1 }).catch(() => {});
    }
  }

  if (e?.NEXT_PUBLIC_SUPABASE_URL && set("NEXT_PUBLIC_SUPABASE_URL")) {
    try {
      const res = await fetch(new URL("/auth/v1/health", e.NEXT_PUBLIC_SUPABASE_URL), {
        headers: { apikey: e.NEXT_PUBLIC_SUPABASE_ANON_KEY },
        signal: AbortSignal.timeout(5000),
      });
      checks.push({
        name: "Supabase login service",
        ok: res.ok,
        detail: `Answered ${res.status}.`,
        fix: res.ok ? undefined : "Check NEXT_PUBLIC_SUPABASE_ANON_KEY and that the Supabase service is Running (healthy).",
      });
    } catch (err) {
      checks.push({
        name: "Supabase login service",
        ok: false,
        detail: `No answer: ${err instanceof Error ? err.message : String(err)}`,
        fix: "Check NEXT_PUBLIC_SUPABASE_URL is the Supabase Kong address (https) and the service is running.",
      });
    }
  }

  const allOk = checks.every((c) => c.ok);
  const lines = [
    allOk ? "FaBraH setup: ALL OK" : "FaBraH setup: SOMETHING TO FIX",
    "",
    ...checks.flatMap((c) => [`${c.ok ? "OK     " : "PROBLEM"}  ${c.name}: ${c.detail}`, ...(c.fix ? [`         Fix: ${c.fix}`] : [])]),
  ];
  return new Response(lines.join("\n") + "\n", {
    status: allOk ? 200 : 503,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}
