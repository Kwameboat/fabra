/** Live carrier prices and the partner forwarder's rate sheet, against a real seeded Postgres (no live APIs). */
import { http, HttpResponse } from "msw";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { server } from "../msw/server";

const url = process.env.TEST_DATABASE_URL;
if (url) {
  process.env.DATABASE_URL = url;
  process.env.LIVE_CARRIER_RATES = "true";
  process.env.LIVE_CARRIER_TIMEOUT_MS = "300";
}
const STAFF = "5b5b5b5b-5b5b-4b5b-8b5b-5b5b5b5b5b5b";
const FORWARDER = "Test Forwarder GH";
const SHEET = "https://sheets.test/rates.csv";

describe.skipIf(!url)("live rates and forwarder sheet", async () => {
  const sql = postgres(url ?? "", { max: 1 });
  const { createEstimate } = await import("@/lib/shipping/service");
  const { setLiveAdaptersForTests } = await import("@/lib/shipping/live");
  const { liveCard } = await import("@/lib/shipping/live/types");
  const { syncForwarderSheet } = await import("@/lib/admin/shipping");
  const { RATE_CSV_HEADERS } = await import("@/lib/shipping/rate-csv");

  const UK_BOX = { origin: { country: "GB", city: "London" }, destination: { country: "GH", region: "Greater Accra", delivery: "pickup" }, packages: [{ lengthCm: 50, widthCm: 40, heightCm: 30, weightKg: 12, quantity: 1 }] };

  async function cleanup() {
    await sql`delete from public.rate_cards where forwarder = ${FORWARDER}`;
    await sql`delete from public.config_audit_log where changed_by = ${STAFF}`;
    await sql`delete from auth.users where id = ${STAFF}`;
  }
  beforeAll(async () => {
    await cleanup();
    await sql`insert into auth.users (id, phone) values (${STAFF}, '233241880002')`;
  });
  afterAll(async () => {
    setLiveAdaptersForTests(undefined);
    await cleanup();
    await sql.end();
  });

  it("uses a live carrier quote over the rate card for that method, and ignores slow or failing carriers", async () => {
    setLiveAdaptersForTests([
      { name: "fake_dhl", quote: async (req) => [liveCard({ source: "fake_dhl", product: "P", name: "DHL EXPRESS WORLDWIDE", forwarder: "DHL Express (live rate)", method: "express", req, priceMinor: 10_000, currency: "USD", transitDaysMin: 3, transitDaysMax: 5 })] },
      { name: "broken", quote: async () => Promise.reject(new Error("down")) },
      { name: "slow", quote: () => new Promise((r) => setTimeout(() => r([]), 5_000)) },
    ]);
    const started = Date.now();
    const est = await createEstimate(UK_BOX, null);
    expect(Date.now() - started).toBeLessThan(3_000);
    const express = est.result.methods.find((m) => m.method === "express")!;
    expect(express).toMatchObject({ rateCardId: "live:fake_dhl:P", forwarder: "DHL Express (live rate)", isPlaceholder: false, chargeable: { unit: "shipment", value: 1 }, usd: expect.objectContaining({ totalMinor: 10_000 }) });
    // Other methods still come from rate cards.
    expect(est.result.methods.find((m) => m.method === "air")!.rateCardId).not.toMatch(/^live:/);
  });

  it("syncs the forwarder's sheet: adds lanes, updates by name and switches off removed lanes", async () => {
    const row = (name: string, rate: string) => {
      const r: Record<string, string> = Object.fromEntries(RATE_CSV_HEADERS.map((h) => [h, ""]));
      Object.assign(r, { name, origin_country: "CN", dest_country: "GH", method: "sea_lcl", cargo_type: "general", pricing_type: "per_cbm", rate_per_cbm: rate, min_cbm: "1", min_charge: "0", currency: "USD", transit_days_min: "35", transit_days_max: "50", valid_from: "2026-01-01", active: "true" });
      return RATE_CSV_HEADERS.map((h) => r[h]).join(",");
    };
    let csv = [RATE_CSV_HEADERS.join(","), row("Test sheet lane A", "250"), row("Test sheet lane B", "300")].join("\n");
    server.use(http.get(SHEET, () => new HttpResponse(csv, { headers: { "Content-Type": "text/csv" } })));

    expect(await syncForwarderSheet({ url: SHEET, forwarder: FORWARDER }, STAFF)).toEqual({ added: 2, updated: 0, deactivated: 0 });
    csv = [RATE_CSV_HEADERS.join(","), row("Test sheet lane A", "260")].join("\n");
    expect(await syncForwarderSheet({ url: SHEET, forwarder: FORWARDER }, null)).toEqual({ added: 0, updated: 1, deactivated: 1 });
    const lanes = await sql`select name, active, version, is_placeholder, pricing from public.rate_cards where forwarder = ${FORWARDER} order by name`;
    expect(lanes.map((l) => [l.name, l.active, l.version, l.is_placeholder])).toEqual([
      ["Test sheet lane A", true, 2, false],
      ["Test sheet lane B", false, 1, false],
    ]);
    expect((lanes[0]!.pricing as { ratePerCbmMinor: number }).ratePerCbmMinor).toBe(26_000);

    server.use(http.get(SHEET, () => new HttpResponse("name,method\nBad,teleport", { headers: { "Content-Type": "text/csv" } })));
    await expect(syncForwarderSheet({ url: SHEET, forwarder: FORWARDER }, null)).rejects.toThrow(/errors/);
    await expect(syncForwarderSheet({ url: "http://insecure.test/x.csv", forwarder: FORWARDER }, null)).rejects.toThrow(/https/);
  });
});
