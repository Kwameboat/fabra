import { readdir } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

type Check = { name: string; ok: boolean; detail: string; fix?: string };

/**
 * Plain-language setup check for a fresh deploy: open /api/health on a phone and it says which
 * setting or step is missing. Never prints secret values, only whether they are set.
 * /api/health?live=1 also calls each live service once (one Elim search uses one API request).
 */
export async function GET(req: Request) {
  const live = new URL(req.url).searchParams.get("live") === "1";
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
  for (const k of [
    "DATABASE_URL",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "APP_URL",
    "RECEIPT_LINK_SECRET",
  ]) {
    checks.push({
      name: k,
      ok: set(k),
      detail: set(k) ? "set" : "missing",
      fix: set(k) ? undefined : `Add ${k} in Coolify > app > Environment Variables, then Redeploy.`,
    });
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
    try {
      await sql`select 1`;
      checks.push({ name: "Database connection", ok: true, detail: `Connected to ${host}.` });

      let expected: number | undefined;
      try {
        expected = (await readdir(path.join(process.cwd(), "supabase", "migrations"))).filter((f) =>
          /^\d+_.+\.sql$/.test(f),
        ).length;
      } catch {
        /* folder not shipped: skip the count */
      }
      const [{ n: applied }] = await sql<{ n: number }[]>`
        select case when to_regclass('supabase_migrations.schema_migrations') is null then 0
               else (select count(*)::int from supabase_migrations.schema_migrations) end as n`;
      const tablesOk = expected === undefined ? applied > 0 : applied >= expected;
      checks.push({
        name: "Database tables",
        ok: tablesOk,
        detail:
          expected === undefined ? `${applied} migration(s) applied.` : `${applied} of ${expected} migrations applied.`,
        fix: tablesOk ? undefined : "Coolify > app > Terminal > Connect, type: pnpm db:deploy && pnpm db:seed",
      });

      if (applied > 0) {
        const [{ n: cards }] = await sql<{ n: number }[]>`
          select case when to_regclass('public.rate_cards') is null then 0 else (select count(*)::int from public.rate_cards) end as n`;
        checks.push({
          name: "Starting data",
          ok: cards > 0,
          detail: `${cards} shipping rate card(s).`,
          fix: cards > 0 ? undefined : "Coolify > app > Terminal > Connect, type: pnpm db:seed",
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      checks.push({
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
        fix: res.ok
          ? undefined
          : "Check NEXT_PUBLIC_SUPABASE_ANON_KEY and that the Supabase service is Running (healthy).",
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

  if (e) checks.push(...(await integrationChecks(e, live)));

  const allOk = checks.every((c) => c.ok);
  const lines = [
    allOk ? "FaBraH setup: ALL OK" : "FaBraH setup: SOMETHING TO FIX",
    live ? "(live service checks included)" : "Open /api/health?live=1 to also test the live services.",
    "",
    ...checks.flatMap((c) => [
      `${c.ok ? "OK     " : "PROBLEM"}  ${c.name}: ${c.detail}`,
      ...(c.fix ? [`         Fix: ${c.fix}`] : []),
    ]),
  ];
  return new Response(lines.join("\n") + "\n", {
    status: allOk ? 200 : 503,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

const errText = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 300);
const trimSlash = (u: string) => (u.endsWith("/") ? u.slice(0, -1) : u);

/** Which integrations are live or still on demo data, and with ?live=1 one real call to each. */
async function integrationChecks(e: ReturnType<typeof env>, live: boolean): Promise<Check[]> {
  const out: Check[] = [];
  const demo = (name: string, setting: string, fix: string) =>
    out.push({ name, ok: true, detail: `demo data (${setting}). Fine for testing.`, fix });

  // Products
  if (e.CATALOG_PROVIDER === "mock")
    demo(
      "Products",
      "CATALOG_PROVIDER=mock",
      "For real products set CATALOG_PROVIDER=apify and APIFY_TOKEN (or elim and ELIM_API_KEY).",
    );
  else if (!live) out.push({ name: "Products", ok: true, detail: `live (${e.CATALOG_PROVIDER}).` });
  else {
    try {
      const { getCatalog } = await import("@/lib/catalog/service");
      const items = await getCatalog().searchByText("phone case");
      out.push({
        name: "Products",
        ok: items.length > 0,
        detail: items.length
          ? `live (${e.CATALOG_PROVIDER}): test search found ${items.length}, first "${items[0]!.titleEn.slice(0, 60)}".`
          : `live (${e.CATALOG_PROVIDER}) but the test search found nothing.`,
        fix: items.length
          ? undefined
          : "The test search found nothing: check the provider dashboard (credit left, key active).",
      });
    } catch (err) {
      out.push({
        name: "Products",
        ok: false,
        detail: `live (${e.CATALOG_PROVIDER}) test search failed: ${errText(err)}`,
        fix:
          e.CATALOG_PROVIDER === "apify"
            ? /\(40[13]\)/.test(errText(err))
              ? "Wrong APIFY_TOKEN: copy it again from Apify Console > Settings > API & Integrations."
              : "Check Apify Console > Billing (credit left) and the actor's last run under Runs."
            : /request limit|quota|credit/i.test(errText(err))
              ? "Elim quota used up: buy a plan (Individual $10/month) or credits in the Elim dashboard, then reload this page."
              : "401/403 = wrong ELIM_API_KEY. Otherwise check the Elim dashboard.",
      });
    }
  }

  // Exchange rates
  if (e.FX_PROVIDER === "mock" || !e.FX_API_URL)
    demo(
      "Exchange rates",
      "placeholder rates",
      "Set FX_PROVIDER=http and FX_API_URL=https://open.er-api.com/v6/latest/USD (free, no key).",
    );
  else if (!live) out.push({ name: "Exchange rates", ok: true, detail: "live." });
  else {
    try {
      const { getFxProvider } = await import("@/lib/fx/service");
      const r = await getFxProvider().fetchRates();
      out.push({
        name: "Exchange rates",
        ok: true,
        detail: `live: 1 CNY = GHS ${Number(r.CNY_GHS).toFixed(4)}, 1 USD = GHS ${Number(r.USD_GHS).toFixed(4)}.`,
      });
    } catch (err) {
      out.push({
        name: "Exchange rates",
        ok: false,
        detail: `live fetch failed: ${errText(err)}`,
        fix: "Check FX_API_URL.",
      });
    }
  }

  // AI assistant
  if (e.AI_MODE === "mock")
    demo("AI assistant", "AI_MODE=mock", "For the real assistant set AI_MODE=openrouter and OPENROUTER_API_KEY.");
  else if (!live)
    out.push({ name: "AI assistant", ok: true, detail: `live (OpenRouter, ${e.OPENROUTER_MODEL_AGENT}).` });
  else {
    try {
      const base = trimSlash(e.OPENROUTER_BASE_URL);
      const key = await fetch(`${base}/key`, {
        headers: { Authorization: `Bearer ${e.OPENROUTER_API_KEY}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!key.ok) throw new Error(`OpenRouter key check answered ${key.status}`);
      const credit = ((await key.json()) as { data?: { limit_remaining?: number | null } }).data?.limit_remaining;
      const models = await fetch(`${base}/models`, { signal: AbortSignal.timeout(8000) });
      const ids = models.ok
        ? new Set(((await models.json()) as { data: { id: string }[] }).data.map((m) => m.id))
        : null;
      const missing = ids ? [e.OPENROUTER_MODEL_AGENT, e.OPENROUTER_MODEL_FAST].filter((m) => !ids.has(m)) : [];
      out.push({
        name: "AI assistant",
        ok: missing.length === 0,
        detail: `live (OpenRouter): key works${typeof credit === "number" ? `, $${credit.toFixed(2)} of its limit left` : ""}${missing.length ? `; model not available: ${missing.join(", ")}` : `; model ${e.OPENROUTER_MODEL_AGENT}`}.`,
        fix: missing.length
          ? "Delete OPENROUTER_MODEL_AGENT / OPENROUTER_MODEL_FAST in Coolify to use the defaults, or pick ids from openrouter.ai/models."
          : undefined,
      });
    } catch (err) {
      out.push({
        name: "AI assistant",
        ok: false,
        detail: `live check failed: ${errText(err)}`,
        fix: "401 = wrong OPENROUTER_API_KEY. 402 = add credit at openrouter.ai/settings/credits.",
      });
    }
  }

  // The rest: mode only.
  if (e.PAYSTACK_MODE === "mock")
    demo("Payments", "PAYSTACK_MODE=mock", "Set PAYSTACK_MODE=live with Paystack keys when ready.");
  else
    out.push({
      name: "Payments",
      ok: true,
      detail: `live (Paystack ${e.PAYSTACK_SECRET_KEY.startsWith("sk_test_") ? "TEST" : "LIVE"} key).`,
    });
  out.push(...(await whatsappChecks(e, live)));
  return out;
}

/** WhatsApp: login codes depend on it, so check the Supabase hook secret and Meta number too. */
async function whatsappChecks(e: ReturnType<typeof env>, live: boolean): Promise<Check[]> {
  const out: Check[] = [];
  out.push(
    e.SEND_SMS_HOOK_SECRET
      ? {
          name: "Login codes hook",
          ok: true,
          detail: "SEND_SMS_HOOK_SECRET set (Supabase sends each login code to /api/auth/send-sms-hook).",
        }
      : {
          name: "Login codes hook",
          ok: false,
          detail: "SEND_SMS_HOOK_SECRET missing: nobody can get a login code.",
          fix: "Follow docs/deploy-coolify.md step 5 (secret in the app and GOTRUE_HOOK_SEND_SMS_* in the Supabase compose file).",
        },
  );
  if (e.WHATSAPP_MODE === "mock") {
    out.push({
      name: "WhatsApp",
      ok: true,
      detail:
        "demo (WHATSAPP_MODE=mock): login codes and order updates are NOT sent; they go to the practice inbox /dev/inbox.",
      fix: "Follow docs/whatsapp-login.md, then set WHATSAPP_MODE=live and the WHATSAPP_* values.",
    });
    return out;
  }
  if (e.WHATSAPP_PROVIDER === "evolution") {
    const note = "Evolution API (unofficial WhatsApp Web link: keep volumes low, the number can be banned)";
    if (!live) {
      out.push({
        name: "WhatsApp",
        ok: true,
        detail: `live via ${note}. Open /api/health?live=1 to check the linked phone.`,
      });
      return out;
    }
    try {
      const { EvolutionClient } = await import("@/lib/whatsapp/evolution");
      const state = await new EvolutionClient({
        baseUrl: e.EVOLUTION_API_URL,
        apiKey: e.EVOLUTION_API_KEY,
        instance: e.EVOLUTION_INSTANCE,
      }).connectionState();
      out.push({
        name: "WhatsApp",
        ok: state === "open",
        detail: `live via ${note}; instance "${e.EVOLUTION_INSTANCE}" is ${state}.`,
        fix:
          state === "open"
            ? undefined
            : "Open the Evolution Manager, pick the instance and scan the QR code with the FaBraH phone (WhatsApp > Linked devices).",
      });
    } catch (err) {
      out.push({
        name: "WhatsApp",
        ok: false,
        detail: `Evolution check failed: ${errText(err)}`,
        fix: "401/403 = EVOLUTION_API_KEY is not the server's AUTHENTICATION_API_KEY. 404 = wrong EVOLUTION_INSTANCE name. Timeout = wrong EVOLUTION_API_URL.",
      });
    }
    return out;
  }
  const tpl = `login code template "${e.WHATSAPP_OTP_TEMPLATE}" (${e.WHATSAPP_OTP_LANGUAGE})`;
  if (!live) {
    out.push({
      name: "WhatsApp",
      ok: true,
      detail: `live; ${tpl}. Open /api/health?live=1 to check the Meta number and token.`,
    });
    return out;
  }
  try {
    const url = `https://graph.facebook.com/${e.WHATSAPP_API_VERSION}/${encodeURIComponent(e.WHATSAPP_PHONE_NUMBER_ID)}?fields=display_phone_number,verified_name,quality_rating,code_verification_status`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${e.WHATSAPP_ACCESS_TOKEN}` },
      signal: AbortSignal.timeout(8000),
    });
    const body = (await res.json().catch(() => ({}))) as {
      display_phone_number?: string;
      verified_name?: string;
      quality_rating?: string;
      error?: { message?: string };
    };
    if (!res.ok) throw new Error(`Meta answered ${res.status}: ${body.error?.message ?? "no details"}`);
    out.push({
      name: "WhatsApp",
      ok: true,
      detail: `live: sending from ${body.display_phone_number ?? "?"} (${body.verified_name ?? "no name"}, quality ${body.quality_rating ?? "?"}); ${tpl}.`,
    });
  } catch (err) {
    out.push({
      name: "WhatsApp",
      ok: false,
      detail: `live check failed: ${errText(err)}`,
      fix: "401/190 = WHATSAPP_ACCESS_TOKEN expired or wrong (use a permanent System User token). 400/100 = wrong WHATSAPP_PHONE_NUMBER_ID (the Phone number ID, not the phone number).",
    });
  }
  return out;
}
