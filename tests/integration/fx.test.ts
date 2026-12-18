/** Live FX without Inngest: the seeded mock rate must not stick once a real provider is configured. */
import postgres from "postgres";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) {
  process.env.DATABASE_URL = url;
  process.env.FX_PROVIDER = "http";
  process.env.FX_API_URL = "https://fx.test/latest/USD";
}

describe.skipIf(!url)("current FX rates with a live provider", async () => {
  const sql = postgres(url ?? "", { max: 1 });
  const { getCurrentRates } = await import("@/lib/fx/service");
  let usdGhs = 15;
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ rates: { GHS: usdGhs, CNY: 7.5 } }), { status: 200 }));

  const startedAt = new Date();
  async function reset() {
    await sql`delete from public.fx_rates where source = 'provider' or (source = 'mock' and fetched_at >= ${startedAt})`;
  }

  afterEach(async () => {
    vi.unstubAllGlobals();
    fetchMock.mockClear();
    await reset();
  });
  afterAll(async () => {
    await reset();
    await sql.end();
  });

  it("replaces the seeded mock rate with a fetched one", async () => {
    await reset();
    await sql`insert into public.fx_rates (base, quote, rate, source) values ('CNY','GHS','2.05','mock'), ('USD','GHS','14.8','mock')`;
    vi.stubGlobal("fetch", fetchMock);
    const r = await getCurrentRates();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(Number(r.USD_GHS)).toBe(15);
    expect(Number(r.CNY_GHS)).toBe(2);
    // Fresh provider rows are used without another fetch.
    await getCurrentRates();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("refetches provider rates older than 6 hours, and keeps the stored rate if the fetch fails", async () => {
    // Other suites store fresh mock rows; clear recent rows so the 7-hour-old provider rate is the latest.
    await sql`delete from public.fx_rates where fetched_at > now() - interval '6 hours' and source <> 'manual'`;
    await sql`insert into public.fx_rates (base, quote, rate, source, fetched_at) values
      ('CNY','GHS','1.9','provider', now() - interval '7 hours'), ('USD','GHS','14.25','provider', now() - interval '7 hours')`;
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 503 })));
    expect(Number((await getCurrentRates()).USD_GHS)).toBe(14.25);

    usdGhs = 16.5;
    vi.stubGlobal("fetch", fetchMock);
    expect(Number((await getCurrentRates()).USD_GHS)).toBe(16.5);
  });
});
