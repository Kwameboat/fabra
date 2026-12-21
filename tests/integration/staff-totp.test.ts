/** Authenticator sign-in for staff: set-up, the kept Supabase code, one-time use, customers never relayed. */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { stepAt, totpAt } from "@/lib/auth/totp/core";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
const STAFF = "88888888-8888-4888-8888-888888888881";
const CUSTOMER = "88888888-8888-4888-8888-888888888882";
const STAFF_PHONE = "+233241330001";
const CUSTOMER_PHONE = "+233241330002";

describe.skipIf(!url)("staff authenticator sign-in", async () => {
  const sql = postgres(url ?? "", { max: 1 });
  const totp = await import("@/lib/auth/totp");
  const ids = [STAFF, CUSTOMER];

  async function cleanup() {
    await sql`delete from public.staff_login_relay where phone in ${sql([STAFF_PHONE, CUSTOMER_PHONE])}`;
    await sql`delete from auth.users where id in ${sql(ids)}`;
  }
  beforeAll(async () => {
    await cleanup();
    await sql`insert into auth.users (id, phone) values (${STAFF}, '233241330001'), (${CUSTOMER}, '233241330002')`;
    await sql`update public.users set role = 'admin' where id = ${STAFF}`;
  });
  afterAll(async () => {
    await cleanup();
    await sql.end();
  });

  let secret = "";
  const now = (offset = 0) => totpAt(secret, stepAt(Date.now()) + offset);

  it("sets up only after a correct code", async () => {
    expect(await totp.getTotpStatus(STAFF)).toBe("off");
    const started = await totp.startTotpSetup(STAFF, STAFF_PHONE);
    secret = started!.secret;
    expect(started!.uri).toContain("otpauth://totp/");
    expect(await totp.getTotpStatus(STAFF)).toBe("pending");
    expect((await totp.pendingTotpSetup(STAFF, STAFF_PHONE))!.secret).toBe(secret);
    // Not active yet: login code isn't kept.
    expect(await totp.keepStaffLoginCode(STAFF_PHONE, "111111")).toBe(false);
    expect(await totp.confirmTotpSetup(STAFF, "000000")).toBe(false);
    expect(await totp.confirmTotpSetup(STAFF, now(-1))).toBe(true);
    expect(await totp.getTotpStatus(STAFF)).toBe("on");
    expect(await totp.startTotpSetup(STAFF, STAFF_PHONE)).toBeNull();
    const [row] = await sql`select secret_enc from public.staff_totp where user_id = ${STAFF}`;
    expect(row!.secret_enc).not.toContain(secret);
  });

  it("swaps a valid authenticator code for Supabase's kept code, once", async () => {
    expect(await totp.keepStaffLoginCode(STAFF_PHONE, "424242")).toBe(true);
    expect(await totp.exchangeAuthenticatorCode(STAFF_PHONE, "999999")).toBeNull();
    expect(await totp.exchangeAuthenticatorCode(STAFF_PHONE, now())).toBe("424242");
    // Kept code is gone and the same authenticator code can't be reused.
    expect(await totp.keepStaffLoginCode(STAFF_PHONE, "525252")).toBe(true);
    expect(await totp.exchangeAuthenticatorCode(STAFF_PHONE, now())).toBeNull();
    expect(await totp.exchangeAuthenticatorCode(STAFF_PHONE, now(1))).toBe("525252");
  });

  it("never keeps codes for customers or for staff who lost the role", async () => {
    expect(await totp.keepStaffLoginCode(CUSTOMER_PHONE, "123123")).toBe(false);
    await sql`update public.users set role = 'customer' where id = ${STAFF}`;
    expect(await totp.keepStaffLoginCode(STAFF_PHONE, "123123")).toBe(false);
    await sql`update public.users set role = 'admin' where id = ${STAFF}`;
  });

  it("can be removed only with a current code", async () => {
    await sql`update public.staff_totp set last_step = 0 where user_id = ${STAFF}`;
    expect(await totp.disableTotp(STAFF, "000000")).toBe(false);
    expect(await totp.disableTotp(STAFF, now())).toBe(true);
    expect(await totp.getTotpStatus(STAFF)).toBe("off");
  });
});
