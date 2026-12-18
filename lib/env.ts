import { z } from "zod";

/**
 * Server environment, validated with Zod. Every integration defaults to its mock so the
 * app runs end to end locally with no real keys. See .env.example for documentation.
 */
const bool = z
  .enum(["true", "false", "1", "0"])
  .optional()
  .transform((v) => v === "true" || v === "1");

/** Optional URL where an empty value (as in .env.example) means "not set". */
const optionalUrl = z.preprocess((v) => (v === "" ? undefined : v), z.string().url().optional());

const serverSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  APP_EMAIL_DOMAIN: z.string().default("fabra.example"),

  DATABASE_URL: z.string().default("postgresql://postgres:postgres@127.0.0.1:54322/postgres"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().default("http://127.0.0.1:54321"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().default(""),
  SUPABASE_SERVICE_ROLE_KEY: z.string().default(""),
  /** Standard Webhooks secret for the Supabase Send SMS hook, format "v1,whsec_<base64>". */
  SEND_SMS_HOOK_SECRET: z.string().default(""),

  OTP_CHANNEL: z.enum(["whatsapp", "sms"]).default("whatsapp"),
  SMS_PROVIDER: z.enum(["stub"]).default("stub"),

  WHATSAPP_MODE: z.enum(["mock", "live"]).default("mock"),
  /** meta: official Cloud API (templates, Meta fees). evolution: self-hosted Evolution API (unofficial, ban risk). */
  WHATSAPP_PROVIDER: z.enum(["meta", "evolution"]).default("meta"),
  /** Evolution API: server address, its global API key (AUTHENTICATION_API_KEY) and the instance name. */
  EVOLUTION_API_URL: z.string().default(""),
  EVOLUTION_API_KEY: z.string().default(""),
  EVOLUTION_INSTANCE: z.string().default(""),
  /** Evolution safety limits (ban protection): whole number per minute / per day, and per customer per day. */
  EVOLUTION_MAX_PER_MINUTE: z.coerce.number().int().positive().default(10),
  EVOLUTION_MAX_PER_DAY: z.coerce.number().int().positive().default(300),
  EVOLUTION_MAX_PER_NUMBER_PER_DAY: z.coerce.number().int().positive().default(8),
  WHATSAPP_API_VERSION: z.string().default("v23.0"),
  WHATSAPP_PHONE_NUMBER_ID: z.string().default(""),
  WHATSAPP_ACCESS_TOKEN: z.string().default(""),
  WHATSAPP_APP_SECRET: z.string().default(""),
  WHATSAPP_VERIFY_TOKEN: z.string().default(""),
  /** Name and language of the approved Authentication template that carries login codes. */
  WHATSAPP_OTP_TEMPLATE: z.string().default("otp_code"),
  WHATSAPP_OTP_LANGUAGE: z.string().default("en"),

  /** Product data: mock (fixtures), elim (Elim Product API) or otapi (OT Commerce). */
  CATALOG_PROVIDER: z.enum(["mock", "elim", "otapi", "apify"]).default("mock"),
  /** Optional second provider tried when the first can't find or can't reach a product. */
  CATALOG_FALLBACK: z.enum(["none", "elim", "otapi", "apify"]).default("none"),
  /** Apify (apify.com): API token from Settings > API & Integrations, and the scraper actor to run. */
  APIFY_TOKEN: z.string().default(""),
  APIFY_ACTOR: z.string().default("cliqtomedia~taobao-1688-scraper"),
  /** 1688 search actor: returns MOQ, price breaks, years on 1688 and certification. */
  APIFY_1688_ACTOR: z.string().default("t3code~1688-product-search-scraper"),
  /** Product-page actors: all photos + options (1688), all photos (Taobao). Empty = use the search row only. */
  APIFY_1688_DETAIL_ACTOR: z.string().default("maksim_lazouski~1688-product-scraper"),
  APIFY_TAOBAO_DETAIL_ACTOR: z.string().default("laptime~taobao-scraper"),
  /** Marketplaces searched by keyword: both, taobao (retail, one piece) or 1688 (wholesale). */
  APIFY_PLATFORM: z.enum(["both", "taobao", "1688"]).default("both"),
  /** Products per marketplace per paid search (each row is billed). */
  APIFY_MAX_ITEMS: z.coerce.number().int().min(1).max(100).default(12),
  OTAPI_BASE_URL: z.string().default("https://otapi.net/service-json/"),
  OTAPI_INSTANCE_KEY: z.string().default(""),
  /** Elim (elim.asia): one key for the Product and Order APIs. Base URL from the Elim dashboard. */
  ELIM_API_URL: z.string().default("https://openapi.elim.asia"),
  ELIM_API_KEY: z.string().default(""),
  ELIM_WEBHOOK_SECRET: z.string().default(""),
  /** true = Elim pays sellers from the FaBraH wallet as soon as the order is created. */
  ELIM_AUTO_PAY: z.preprocess((v) => v === "true" || v === true, z.boolean()).default(false),
  /** BuyEasy (open.buyeasyapi.com) */
  BUYEASY_API_URL: z.string().default("https://api.buyeasysaas.com"),
  BUYEASY_APP_KEY: z.string().default(""),
  BUYEASY_TOKEN: z.string().default(""),
  /** China consolidation warehouse (the forwarder's) that partners ship purchases to. */
  CHINA_WAREHOUSE_NAME: z.string().default(""),
  CHINA_WAREHOUSE_PHONE: z.string().default(""),
  CHINA_WAREHOUSE_PROVINCE: z.string().default(""),
  CHINA_WAREHOUSE_CITY: z.string().default(""),
  CHINA_WAREHOUSE_DISTRICT: z.string().default(""),
  CHINA_WAREHOUSE_ADDRESS: z.string().default(""),
  CHINA_WAREHOUSE_POSTCODE: z.string().default(""),

  FX_PROVIDER: z.enum(["mock", "http"]).default("mock"),
  FX_API_URL: z.string().default(""),
  FX_API_KEY: z.string().default(""),

  PAYSTACK_MODE: z.enum(["mock", "live"]).default("mock"),
  PAYSTACK_SECRET_KEY: z.string().default(""),
  PAYSTACK_PUBLIC_KEY: z.string().default(""),

  /** mock: files on local disk under STORAGE_MOCK_DIR (dev/tests). supabase: private Supabase Storage buckets. */
  STORAGE_MODE: z.enum(["mock", "supabase"]).default("mock"),
  STORAGE_MOCK_DIR: z.string().default(".data/storage"),

  /** Purchasing partner for new paid orders (manual = staff buy by hand from the admin queue). */
  /** Who buys new orders by default: staff by hand, or a buying agent's API. */
  PARTNER_DEFAULT: z.enum(["manual", "elim", "buyeasy"]).default("manual"),
  /** Auto-pay only when the partner's goods price is at most this much above our quote (500 = 5%). */
  PARTNER_PRICE_TOLERANCE_BPS: z.coerce.number().int().min(0).max(5000).default(500),

  /** inline: run background jobs right after the request (dev/tests). inngest: send to Inngest (production). */
  JOBS_MODE: z.enum(["inline", "inngest"]).default("inline"),
  INNGEST_EVENT_KEY: z.string().default(""),
  INNGEST_SIGNING_KEY: z.string().default(""),
  /** Signs public receipt links sent on WhatsApp. */
  RECEIPT_LINK_SECRET: z.string().default(""),

  // AI (OpenRouter). mock = deterministic offline assistant for dev and tests.
  AI_MODE: z.enum(["mock", "openrouter"]).default("mock"),
  OPENROUTER_API_KEY: z.string().default(""),
  OPENROUTER_BASE_URL: z.string().url().default("https://openrouter.ai/api/v1"),
  OPENROUTER_MODEL_AGENT: z.string().default("google/gemini-3.5-flash"),
  OPENROUTER_MODEL_FAST: z.string().default("google/gemini-3.1-flash-lite"),
  /** Comma-separated fallback models tried when the main model fails. */
  OPENROUTER_MODEL_FALLBACKS: z.string().default(""),
  OPENROUTER_EMBEDDING_MODEL: z.string().default("openai/text-embedding-3-small"),
  /** OpenRouter server-side web search/fetch tools (beta). */
  AI_WEB_TOOLS: bool,
  /** Comma-separated domains the web search should prefer (where the engine supports it). */
  AI_WEB_ALLOWED_DOMAINS: z.string().default(""),
  AI_DAILY_SPEND_CAP_USD: z.coerce.number().nonnegative().default(10),

  /** Live courier/freight rating APIs for the estimator (skeleton only; off). */
  LIVE_CARRIER_RATES: bool,
  LIVE_CARRIER_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  /** DHL Express MyDHL API (developer.dhl.com/express): live express prices for the estimator. */
  DHL_EXPRESS_API_URL: z.string().default("https://express.api.dhl.com/mydhlapi"),
  DHL_EXPRESS_API_KEY: z.string().default(""),
  DHL_EXPRESS_API_SECRET: z.string().default(""),
  DHL_EXPRESS_ACCOUNT: z.string().default(""),
  /** SeaRates Logistics Explorer (searates.com): live air, LCL and FCL prices from many forwarders. */
  SEARATES_PLATFORM_ID: z.string().default(""),
  SEARATES_API_KEY: z.string().default(""),
  /** CSV (e.g. a published Google Sheet) of a partner forwarder's rates, synced daily into rate cards. */
  FORWARDER_SHEET_URL: z.string().default(""),
  FORWARDER_SHEET_NAME: z.string().default(""),

  /** Observability (M8). All optional: without them nothing is sent. */
  SENTRY_DSN: optionalUrl,
  NEXT_PUBLIC_SENTRY_DSN: optionalUrl,
  SENTRY_ENVIRONMENT: z.string().optional(),
  SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0.05),
  NEXT_PUBLIC_POSTHOG_KEY: z.string().optional(),
  NEXT_PUBLIC_POSTHOG_HOST: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().url().default("https://eu.i.posthog.com"),
  ),

  DEV_TOOLS: bool,
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
});

export type ServerEnv = z.infer<typeof serverSchema>;

let cached: ServerEnv | undefined;

/** Settings that pick a mode: matched case-insensitively, so "Apify" or "LIVE" work too. */
const MODE_KEYS = new Set([
  "OTP_CHANNEL",
  "SMS_PROVIDER",
  "WHATSAPP_MODE",
  "WHATSAPP_PROVIDER",
  "CATALOG_PROVIDER",
  "CATALOG_FALLBACK",
  "APIFY_PLATFORM",
  "FX_PROVIDER",
  "PAYSTACK_MODE",
  "STORAGE_MODE",
  "PARTNER_DEFAULT",
  "JOBS_MODE",
  "AI_MODE",
  "LOG_LEVEL",
]);

/**
 * Forgives copy-paste slips in hosting dashboards: surrounding spaces and quotes are dropped from
 * every value, and mode settings are lower-cased.
 */
export function cleanEnv(source: Record<string, string | undefined>): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(source)) {
    if (typeof v !== "string") {
      out[k] = v;
      continue;
    }
    let s = v.trim();
    if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))))
      s = s.slice(1, -1).trim();
    out[k] = MODE_KEYS.has(k) ? s.toLowerCase() : s;
  }
  return out;
}

export function env(): ServerEnv {
  if (!cached) {
    const parsed = serverSchema.safeParse(cleanEnv(process.env));
    if (!parsed.success) {
      throw new Error(`Invalid environment variables:\n${z.prettifyError(parsed.error)}`);
    }
    cached = parsed.data;
    assertLiveConfig(cached);
  }
  return cached;
}

/** Fail fast when an integration is switched to live without its secrets. */
function assertLiveConfig(e: ServerEnv) {
  const usesElim = e.CATALOG_PROVIDER === "elim" || e.CATALOG_FALLBACK === "elim" || e.PARTNER_DEFAULT === "elim";
  if (usesElim && (!e.ELIM_API_URL || !e.ELIM_API_KEY))
    throw new Error("ELIM_API_URL and ELIM_API_KEY are required to use Elim");
  if ((e.CATALOG_PROVIDER === "apify" || e.CATALOG_FALLBACK === "apify") && !e.APIFY_TOKEN)
    throw new Error("APIFY_TOKEN is required to use Apify");
  if ((e.CATALOG_PROVIDER === "otapi" || e.CATALOG_FALLBACK === "otapi") && !e.OTAPI_INSTANCE_KEY)
    throw new Error("OTAPI_INSTANCE_KEY is required to use OTAPI");
  if (e.PARTNER_DEFAULT === "buyeasy" && (!e.BUYEASY_APP_KEY || !e.BUYEASY_TOKEN))
    throw new Error("BUYEASY_APP_KEY and BUYEASY_TOKEN are required when PARTNER_DEFAULT=buyeasy");
  if (e.PARTNER_DEFAULT !== "manual" && (!e.CHINA_WAREHOUSE_ADDRESS || !e.CHINA_WAREHOUSE_PHONE))
    throw new Error("CHINA_WAREHOUSE_* is required when a purchasing partner is the default");
  if (e.JOBS_MODE === "inngest" && (!e.INNGEST_EVENT_KEY || !e.INNGEST_SIGNING_KEY))
    throw new Error("INNGEST_EVENT_KEY and INNGEST_SIGNING_KEY are required when JOBS_MODE=inngest");
  if (e.STORAGE_MODE === "supabase" && !e.SUPABASE_SERVICE_ROLE_KEY)
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is required when STORAGE_MODE=supabase");
  if (e.PAYSTACK_MODE === "live" && !e.PAYSTACK_SECRET_KEY)
    throw new Error("PAYSTACK_SECRET_KEY is required when PAYSTACK_MODE=live");
  if (e.FX_PROVIDER === "http" && !e.FX_API_URL) throw new Error("FX_API_URL is required when FX_PROVIDER=http");
  if (e.AI_MODE === "openrouter" && !e.OPENROUTER_API_KEY)
    throw new Error("OPENROUTER_API_KEY is required when AI_MODE=openrouter");
  if (e.WHATSAPP_MODE === "live") {
    const keys =
      e.WHATSAPP_PROVIDER === "evolution"
        ? (["EVOLUTION_API_URL", "EVOLUTION_API_KEY", "EVOLUTION_INSTANCE"] as const)
        : (["WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_APP_SECRET"] as const);
    for (const k of keys) {
      if (!e[k])
        throw new Error(`${k} is required when WHATSAPP_MODE=live and WHATSAPP_PROVIDER=${e.WHATSAPP_PROVIDER}`);
    }
  }
}

/** Dev-only pages (mock WhatsApp inbox, mock checkout) are on outside production or when DEV_TOOLS=true. */
export function devToolsEnabled(e: ServerEnv = env()) {
  return e.NODE_ENV !== "production" || e.DEV_TOOLS;
}

/** For tests only. */
export function resetEnvCache() {
  cached = undefined;
}
