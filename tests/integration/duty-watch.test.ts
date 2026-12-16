/** Duty watcher against a real seeded Postgres: page changes become proposals, staff approve or reject. */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
const STAFF = "6c6c6c6c-6c6c-4c6c-8c6c-6c6c6c6c6c6c";
const PAGE = "https://gra.gov.gh/test-duty-watch/";

describe.skipIf(!url)("duty watcher", async () => {
  const sql = postgres(url ?? "", { max: 1 });
  const { addDutySource, checkDutySources, decideDutyProposal, listDutyWatch, loadGhanaRates, setDutySourceActive } = await import("@/lib/duty/watch");
  const { loadDutyBps } = await import("@/lib/config/pricing");

  let html = "";
  let status = 200;
  const fetchImpl = (async (input: RequestInfo | URL) => {
    if (String(input) !== PAGE) throw new Error("unexpected url " + String(input));
    return new Response(html, { status });
  }) as typeof fetch;

  let saved: { id: string; active: boolean }[] = [];
  let dutyRows: Record<string, unknown>[] = [];
  async function cleanup() {
    await sql`delete from public.duty_proposals where source_id in (select id from public.duty_sources where url = ${PAGE})`;
    await sql`delete from public.duty_sources where url = ${PAGE}`;
    await sql`delete from public.config_audit_log where changed_by = ${STAFF}`;
    await sql`delete from public.users where id = ${STAFF}`;
    await sql`delete from auth.users where id = ${STAFF}`;
  }
  beforeAll(async () => {
    await cleanup();
    dutyRows = await sql`select * from public.duty_config where country = 'GH'`;
    saved = await sql`select id, active from public.duty_sources`;
    await sql`update public.duty_sources set active = false`;
    await sql`insert into auth.users (id, phone) values (${STAFF}, '233241880003')`;
    await sql`insert into public.users (id, phone, role) values (${STAFF}, '233241880003', 'staff') on conflict (id) do update set role = 'staff'`;
  });
  afterAll(async () => {
    for (const r of dutyRows) await sql`update public.duty_config set components = ${sql.json(r.components as never)}, notes = ${r.notes as string}, verified = ${r.verified as boolean} where id = ${r.id as string}`;
    for (const s of saved) await sql`update public.duty_sources set active = ${s.active} where id = ${s.id}`;
    await cleanup();
    await sql.end();
  });

  it("loads the published Ghana rates with VAT cascading on duty", async () => {
    expect(await loadGhanaRates(STAFF)).toBeGreaterThan(0);
    const bps = await loadDutyBps("GH");
    expect(bps.clothing).toBe(4745);
    expect(bps.electronics_battery).toBe(3345);
  });

  it("turns a changed page into proposals, once, and applies them only on approval", async () => {
    await addDutySource(PAGE, "Test GRA page", STAFF);
    html = "<p>VAT is charged at 15% and NHIL 2.5%.</p>";
    let r = await checkDutySources({ fetchImpl });
    expect(r).toEqual({ checked: 1, changed: 1, proposals: 0, errors: 0 });

    html = "<p>VAT is charged at 16% and NHIL 2.5%.</p>";
    r = await checkDutySources({ fetchImpl });
    expect(r.proposals).toBe(7);
    r = await checkDutySources({ fetchImpl });
    expect(r).toEqual({ checked: 1, changed: 0, proposals: 0, errors: 0 });

    const before = (await loadDutyBps("GH")).clothing;
    const { pending } = await listDutyWatch();
    const clothing = pending.find((p) => p.itemCategory === "clothing")!;
    expect(clothing.summary).toBe("Test GRA page: VAT 15% → 16%");
    expect((await loadDutyBps("GH")).clothing).toBe(before);

    await decideDutyProposal(clothing.id, true, STAFF);
    expect((await loadDutyBps("GH")).clothing).toBe(before + 120);
    await expect(decideDutyProposal(clothing.id, true, STAFF)).rejects.toThrow(/already handled/);
    const shoes = pending.find((p) => p.itemCategory === "shoes")!;
    await decideDutyProposal(shoes.id, false, STAFF);
    const [row] = await sql`select status from public.duty_proposals where id = ${shoes.id}`;
    expect(row!.status).toBe("rejected");
  });

  it("replaces an older pending change with the newer one", async () => {
    html = "<p>VAT is charged at 17% and NHIL 2.5%.</p>";
    await checkDutySources({ fetchImpl });
    const rows = await sql`select status, summary from public.duty_proposals where item_category = 'default' and source_id in (select id from public.duty_sources where url = ${PAGE}) order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(["superseded", "pending"]);
    expect(rows[1]!.summary).toContain("VAT 15% → 17%");
  });

  it("records a page it can't read and keeps going", async () => {
    status = 503;
    const r = await checkDutySources({ fetchImpl });
    expect(r.errors).toBe(1);
    const [s] = await sql`select last_error from public.duty_sources where url = ${PAGE}`;
    expect(s!.last_error).toBe("HTTP 503");
    const src = (await listDutyWatch()).sources.find((x) => x.url === PAGE)!;
    await setDutySourceActive(src.id, false, STAFF);
    expect((await checkDutySources({ fetchImpl })).checked).toBe(0);
  });
});
