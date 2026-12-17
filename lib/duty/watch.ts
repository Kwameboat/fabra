import "server-only";
import { createHash } from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { AdminError } from "@/lib/admin/orders";
import { db, schema } from "@/lib/db";
import { logger } from "@/lib/logger";
import { formatComponents, parseComponents, type DutyComponent } from "./components";
import { ghanaDutyRows } from "./ghana";

/**
 * Duty watcher: reads the official GRA pages once a day, and when a page changes, pulls the levy and
 * tax percentages out of the text with fixed patterns (no AI guessing) and compares them with
 * duty_config. Differences become proposals that staff approve in /admin/shipping/duty; prices only
 * change after that. Import duty bands by HS code are not on these pages and stay with the broker.
 */

/** Only official hosts can be watched (the server fetches these URLs). */
export const DUTY_SOURCE_HOSTS = ["gra.gov.gh", "unipassghana.com", "mofep.gov.gh"];

const MAX_PAGE_CHARS = 2_000_000;
const MAX_STORED_TEXT = 100_000;

/** Canonical levy keys and how they are written on GRA pages and in our component names. */
export const LEVY_PATTERNS: Record<string, RegExp> = {
  VAT: /\b(?:value[- ]added tax|VAT)\b(?!\s*Act)/gi,
  NHIL: /\b(?:NHIL|National Health Insurance Levy)\b/gi,
  GETFund: /\b(?:GETFund|GET Fund|Ghana Education Trust Fund)(?:\s+Levy)?\b/gi,
  "ECOWAS levy": /\bECOWAS\s+(?:Trade\s+Liberali[sz]ation\s+)?Levy\b/gi,
  "AU levy": /\b(?:AU|African Union)\s+(?:Import\s+)?Levy\b/gi,
  "EXIM levy": /\b(?:EXIM(?:\s+Bank)?|Export[- ]Import\s+Bank)\s+Levy\b/gi,
  "Special Import Levy": /\bSpecial\s+Import\s+Levy\b/gi,
  "COVID-19 levy": /\bCOVID[- ]?19\s+(?:Health\s+Recovery\s+)?Levy\b/gi,
};

/** Which canonical levy a component is, from its name ("GETFund levy" → "GETFund"). */
export function levyKeyOf(name: string): string | null {
  for (const [key, re] of Object.entries(LEVY_PATTERNS)) {
    if (new RegExp(re.source, "i").test(name)) return key;
  }
  return null;
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h[1-6]|td|th)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#0?37;|&percnt;/g, "%")
    .replace(/&#8211;|&ndash;/g, "-")
    .replace(/&#8217;|&rsquo;/g, "'")
    .replace(/&[a-z]+;|&#\d+;/gi, " ")
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

export interface LevyExtraction {
  /** Levy key → basis points, where the page gives exactly one rate for it. */
  rates: Record<string, number>;
  /** Levies the page gives more than one rate for (e.g. "from 2.5% to 5%"): staff should read the page. */
  ambiguous: string[];
  /** Levies the page says were abolished or repealed. */
  abolished: string[];
}

/**
 * Finds "<levy name> … N%" in the text. The rate must follow the name within the same sentence and
 * before any other levy is named. A levy with two different rates on the page is reported as ambiguous
 * instead of guessed.
 */
export function extractLevyRates(text: string): LevyExtraction {
  const hits: { key: string; index: number; end: number }[] = [];
  for (const [key, re] of Object.entries(LEVY_PATTERNS)) {
    for (const m of text.matchAll(new RegExp(re.source, "gi"))) hits.push({ key, index: m.index!, end: m.index! + m[0].length });
  }
  hits.sort((a, b) => a.index - b.index);
  const found = new Map<string, Set<number>>();
  const abolished = new Set<string>();
  hits.forEach((h, i) => {
    const next = hits.slice(i + 1).find((n) => n.key !== h.key)?.index ?? text.length;
    let window = text.slice(h.end, Math.min(next, h.end + 120));
    const stop = window.search(/\.\s+[A-Z]|\n\n/);
    if (stop >= 0) window = window.slice(0, stop);
    const pct = /(\d{1,2}(?:\.\d{1,2})?)\s*(?:%|per\s*cent|percent)/i.exec(window);
    if (pct && !/\bto\b|\bfrom\b/i.test(window.slice(0, pct.index))) {
      const set = found.get(h.key) ?? new Set<number>();
      set.add(Math.round(Number(pct[1]) * 100));
      found.set(h.key, set);
    } else if (pct) {
      found.set(h.key, new Set([...(found.get(h.key) ?? []), -1]));
    }
    if (/\b(abolish|repeal|scrap|withdrawn)/i.test(window) && !pct) abolished.add(h.key);
  });
  const rates: Record<string, number> = {};
  const ambiguous: string[] = [];
  for (const [key, set] of found) {
    if (set.size === 1 && !set.has(-1)) rates[key] = [...set][0]!;
    else ambiguous.push(key);
  }
  return { rates, ambiguous, abolished: [...abolished].filter((k) => !(k in rates)) };
}

/** Applies extracted rates to one row's components. Only levies the row already has are changed. */
export function applyExtraction(components: DutyComponent[], x: LevyExtraction): { components: DutyComponent[]; changes: string[] } {
  const changes: string[] = [];
  const out: DutyComponent[] = [];
  for (const c of components) {
    const key = levyKeyOf(c.name);
    if (key && x.abolished.includes(key)) {
      changes.push(`${c.name} ${c.rateBps / 100}% → removed (abolished)`);
      continue;
    }
    const rate = key ? x.rates[key] : undefined;
    if (rate !== undefined && rate !== c.rateBps) {
      changes.push(`${c.name} ${c.rateBps / 100}% → ${rate / 100}%`);
      out.push({ ...c, rateBps: rate });
    } else out.push(c);
  }
  return { components: out, changes };
}

async function fetchPage(url: string, fetchImpl: typeof fetch): Promise<string> {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(20_000), redirect: "follow", headers: { "user-agent": "FaBraH duty watcher" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.text();
  return htmlToText(body.slice(0, MAX_PAGE_CHARS));
}

export interface WatchResult {
  checked: number;
  changed: number;
  proposals: number;
  errors: number;
}

/** Checks every active source; called by the daily job and the "Check now" button. */
export async function checkDutySources(opts: { fetchImpl?: typeof fetch } = {}): Promise<WatchResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sources = await db.select().from(schema.dutySources).where(eq(schema.dutySources.active, true)).orderBy(asc(schema.dutySources.createdAt));
  const result: WatchResult = { checked: 0, changed: 0, proposals: 0, errors: 0 };
  for (const s of sources) {
    result.checked++;
    const now = new Date();
    let text: string;
    try {
      text = await fetchPage(s.url, fetchImpl);
    } catch (err) {
      result.errors++;
      await db.update(schema.dutySources).set({ lastCheckedAt: now, lastError: (err as Error).message.slice(0, 300) }).where(eq(schema.dutySources.id, s.id));
      logger.warn({ url: s.url, err: (err as Error).message }, "duty source check failed");
      continue;
    }
    const hash = createHash("sha256").update(text).digest("hex");
    if (hash === s.lastHash) {
      await db.update(schema.dutySources).set({ lastCheckedAt: now, lastError: null }).where(eq(schema.dutySources.id, s.id));
      continue;
    }
    result.changed++;
    const x = extractLevyRates(text);
    result.proposals += await proposeFromExtraction(s, x);
    await db
      .update(schema.dutySources)
      .set({ lastHash: hash, lastText: text.slice(0, MAX_STORED_TEXT), lastCheckedAt: now, lastChangedAt: now, lastError: x.ambiguous.length ? `Couldn't read one clear rate for: ${x.ambiguous.join(", ")}. Please check the page.` : null })
      .where(eq(schema.dutySources.id, s.id));
  }
  logger.info(result, "duty sources checked");
  return result;
}

async function proposeFromExtraction(source: typeof schema.dutySources.$inferSelect, x: LevyExtraction): Promise<number> {
  const rows = await db.select().from(schema.dutyConfig).where(eq(schema.dutyConfig.country, source.country));
  let n = 0;
  for (const row of rows) {
    const current = parseComponents(row.components);
    const { components, changes } = applyExtraction(current, x);
    if (!changes.length) continue;
    await db.transaction(async (tx) => {
      const pending = await tx
        .select()
        .from(schema.dutyProposals)
        .where(and(eq(schema.dutyProposals.country, row.country), eq(schema.dutyProposals.itemCategory, row.itemCategory), eq(schema.dutyProposals.status, "pending")));
      // The same change already waiting: leave it. A different one replaces it.
      if (pending.some((p) => formatComponents(parseComponents(p.components)) === formatComponents(components))) return;
      if (pending.length)
        await tx
          .update(schema.dutyProposals)
          .set({ status: "superseded", decidedAt: new Date() })
          .where(and(eq(schema.dutyProposals.country, row.country), eq(schema.dutyProposals.itemCategory, row.itemCategory), eq(schema.dutyProposals.status, "pending")));
      await tx.insert(schema.dutyProposals).values({ sourceId: source.id, country: row.country, itemCategory: row.itemCategory, components, oldComponents: current, summary: `${source.label}: ${changes.join("; ")}` });
      n++;
    });
  }
  return n;
}

// --- Staff actions -------------------------------------------------------------------------------

export async function listDutyWatch() {
  const [sources, pending] = await Promise.all([
    db.select().from(schema.dutySources).orderBy(asc(schema.dutySources.createdAt)),
    db.select().from(schema.dutyProposals).where(eq(schema.dutyProposals.status, "pending")).orderBy(desc(schema.dutyProposals.createdAt)),
  ]);
  return { sources, pending };
}

export async function pendingDutyProposalCount(): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.dutyProposals).where(eq(schema.dutyProposals.status, "pending"));
  return r?.n ?? 0;
}

async function audit(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], recordKey: string, oldValue: unknown, newValue: unknown, userId: string | null) {
  await tx.insert(schema.configAuditLog).values({ tableName: "duty_config", recordKey, oldValue: oldValue ?? null, newValue: newValue ?? null, changedBy: userId });
}

/** Applies a proposal to duty_config. The row stays unverified until a broker confirms it again. */
export async function decideDutyProposal(id: string, approve: boolean, userId: string): Promise<string> {
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(schema.dutyProposals).where(eq(schema.dutyProposals.id, id)).for("update");
    if (!p || p.status !== "pending") throw new AdminError("That change was already handled.");
    const decided = { decidedBy: userId, decidedAt: new Date() };
    if (!approve) {
      await tx.update(schema.dutyProposals).set({ status: "rejected", ...decided }).where(eq(schema.dutyProposals.id, id));
      return "Change rejected";
    }
    const [old] = await tx
      .select()
      .from(schema.dutyConfig)
      .where(and(eq(schema.dutyConfig.country, p.country), eq(schema.dutyConfig.itemCategory, p.itemCategory)));
    const note = `Rates updated ${decided.decidedAt.toISOString().slice(0, 10)} from ${p.summary.split(":")[0]}.`;
    const next = { country: p.country, itemCategory: p.itemCategory, components: parseComponents(p.components), verified: false, notes: [note, old?.notes].filter(Boolean).join(" ").slice(0, 500) };
    if (old) await tx.update(schema.dutyConfig).set({ ...next, updatedAt: new Date() }).where(eq(schema.dutyConfig.id, old.id));
    else await tx.insert(schema.dutyConfig).values(next);
    await audit(tx, `${p.country}:${p.itemCategory}`, old ?? null, next, userId);
    await tx.update(schema.dutyProposals).set({ status: "approved", ...decided }).where(eq(schema.dutyProposals.id, id));
    return `${p.itemCategory} updated`;
  });
}

export function checkSourceUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new AdminError("Enter a full web address, starting with https://");
  }
  if (u.protocol !== "https:") throw new AdminError("The address must start with https://");
  if (!DUTY_SOURCE_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`))) throw new AdminError(`Only official pages can be watched (${DUTY_SOURCE_HOSTS.join(", ")}).`);
  return u.toString();
}

export async function addDutySource(url: string, label: string, userId: string) {
  const clean = checkSourceUrl(url);
  const name = label.trim().slice(0, 120) || new URL(clean).hostname;
  await db.transaction(async (tx) => {
    await tx.insert(schema.dutySources).values({ url: clean, label: name }).onConflictDoUpdate({ target: schema.dutySources.url, set: { label: name, active: true } });
    await tx.insert(schema.configAuditLog).values({ tableName: "duty_sources", recordKey: clean, oldValue: null, newValue: { url: clean, label: name }, changedBy: userId });
  });
}

export async function setDutySourceActive(id: string, active: boolean, userId: string) {
  await db.transaction(async (tx) => {
    const [s] = await tx.update(schema.dutySources).set({ active }).where(eq(schema.dutySources.id, id)).returning();
    if (!s) throw new AdminError("Source not found");
    await tx.insert(schema.configAuditLog).values({ tableName: "duty_sources", recordKey: s.url, oldValue: { active: !active }, newValue: { active }, changedBy: userId });
  });
}

/**
 * Loads GRA's published Ghana rates (lib/duty/ghana.ts) into duty_config. Rows a broker has already
 * confirmed are left alone. Returns how many rows were written.
 */
export async function loadGhanaRates(userId: string | null): Promise<number> {
  return db.transaction(async (tx) => {
    let n = 0;
    for (const row of ghanaDutyRows()) {
      const [old] = await tx
        .select()
        .from(schema.dutyConfig)
        .where(and(eq(schema.dutyConfig.country, row.country), eq(schema.dutyConfig.itemCategory, row.itemCategory)));
      if (old?.verified) continue;
      if (old) await tx.update(schema.dutyConfig).set({ ...row, updatedAt: new Date() }).where(eq(schema.dutyConfig.id, old.id));
      else await tx.insert(schema.dutyConfig).values(row);
      await audit(tx, `${row.country}:${row.itemCategory}`, old ?? null, row, userId);
      n++;
    }
    return n;
  });
}
