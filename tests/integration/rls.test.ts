/**
 * Checks migrations + RLS policies against a real Postgres.
 * Runs only when TEST_DATABASE_URL points at a database where `scripts/db-test-setup.sh` applied
 * tests/db/supabase-stub.sql and all migrations (CI does this). Skipped otherwise.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe.skipIf(!url)("RLS policies", () => {
  const sql = postgres(url ?? "", { max: 1 });

  beforeAll(async () => {
    await sql`delete from auth.users where id in (${A}, ${B})`;
    await sql`insert into auth.users (id, phone) values (${A}, '233241234567'), (${B}, '233201112222')`;
    await sql`insert into public.addresses (user_id, region, city, phone) values (${A}, 'Greater Accra', 'Accra', '+233241234567'), (${B}, 'Ashanti', 'Kumasi', '+233201112222')`;
  });

  afterAll(async () => {
    await sql`delete from public.addresses where user_id in (${A}, ${B})`;
    await sql`delete from auth.users where id in (${A}, ${B})`;
    await sql.end();
  });

  async function asUser<T>(userId: string | null, fn: (tx: postgres.TransactionSql) => Promise<T>) {
    return sql.begin(async (tx) => {
      await tx.unsafe(`set local role ${userId ? "authenticated" : "anon"}`);
      if (userId) await tx`select set_config('request.jwt.claim.sub', ${userId}, true)`;
      return fn(tx);
    }) as Promise<T>;
  }

  it("creates a profile with an E.164 phone when an auth user is created", async () => {
    const [row] = await sql`select phone, role from public.users where id = ${A}`;
    expect(row).toEqual({ phone: "+233241234567", role: "customer" });
  });

  it("customers only see their own profile and addresses", async () => {
    const users = await asUser(A, (tx) => tx`select id from public.users`);
    expect(users.map((r) => r.id)).toEqual([A]);
    const addrs = await asUser(A, (tx) => tx`select city from public.addresses`);
    expect(addrs.map((r) => r.city)).toEqual(["Accra"]);
  });

  it("customers cannot promote themselves", async () => {
    await expect(asUser(A, (tx) => tx`update public.users set role = 'admin' where id = ${A}`)).rejects.toThrow(/row-level security|permission denied/);
  });

  it("customers can edit only safe profile columns", async () => {
    await asUser(A, (tx) => tx`update public.users set name = 'Ama' where id = ${A}`);
    await expect(asUser(A, (tx) => tx`update public.users set phone = '+233209999999' where id = ${A}`)).rejects.toThrow(/permission denied/);
    await expect(asUser(A, (tx) => tx`update public.users set deleted_at = now() where id = ${A}`)).rejects.toThrow(/permission denied/);
    const [row] = await sql`select name, phone from public.users where id = ${A}`;
    expect(row).toEqual({ name: "Ama", phone: "+233241234567" });
  });

  it("customers cannot write orders, payments or credits directly", async () => {
    await expect(asUser(A, (tx) => tx`update public.orders set status = 'DELIVERED'`)).rejects.toThrow(/permission denied/);
    await expect(asUser(A, (tx) => tx`delete from public.payments`)).rejects.toThrow(/permission denied/);
    await expect(asUser(A, (tx) => tx`insert into public.credits (user_id, amount_minor) values (${A}, 100000)`)).rejects.toThrow(/permission denied/);
    await expect(asUser(null, (tx) => tx`delete from public.addresses`)).rejects.toThrow(/permission denied/);
  });

  it("anonymous visitors see no private data", async () => {
    const users = await asUser(null, (tx) => tx`select id from public.users`);
    expect(users).toHaveLength(0);
    const orders = await asUser(null, (tx) => tx`select id from public.orders`);
    expect(orders).toHaveLength(0);
  });

  it("server-only tables are closed to customers", async () => {
    const rows = await asUser(A, (tx) => tx`select key from public.pricing_config`);
    expect(rows).toHaveLength(0);
  });

  it("order numbers start at 100001", async () => {
    const [row] = await sql`select last_value, is_called from public.orders_number_seq`;
    expect(Number(row!.last_value)).toBeGreaterThanOrEqual(100001);
  });
});
