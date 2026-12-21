/**
 * Give a phone number admin (or staff) access, and show its latest login code while
 * WhatsApp sending is still in practice mode. Run in the Coolify app's Terminal:
 *
 *   pnpm admin:access 0241234567            make this number an admin, show its latest code
 *   pnpm admin:access 0241234567 staff      staff instead of admin
 *   pnpm admin:access 0241234567 customer   take access away
 *   pnpm admin:access 0241234567 --reset-authenticator   remove their authenticator app (lost phone)
 *
 * Only someone with Coolify (server) access can run this: nothing is opened on the website.
 * The number must have tapped "Send code" on /login once, so its account exists.
 */
import { parsePhoneNumberFromString } from "libphonenumber-js";
import postgres from "postgres";

const ROLES = ["admin", "staff", "customer"] as const;
type Role = (typeof ROLES)[number];

const args = process.argv.slice(2);
const resetAuthenticator = args.includes("--reset-authenticator");
if (resetAuthenticator) args.splice(args.indexOf("--reset-authenticator"), 1);
const last = args.at(-1)?.toLowerCase();
const roleArg = last && (ROLES as readonly string[]).includes(last) ? (args.pop() as string) : "admin";
const input = args.join(" "); // "024 123 4567" works without quotes
const url = process.env.DATABASE_URL;
if (!url) fail("DATABASE_URL is not set. Run this in the FaBraH app's Terminal in Coolify.");
if (!input) fail("Usage: pnpm admin:access <your WhatsApp number> [admin|staff|customer]");
const role = roleArg.toLowerCase() as Role;
if (!ROLES.includes(role)) fail(`Role must be one of: ${ROLES.join(", ")}`);

const parsed = parsePhoneNumberFromString(input.trim(), "GH");
if (!parsed?.isValid()) fail(`"${input}" is not a valid phone number.`);
const phone = parsed.number; // E.164, e.g. +233241234567

const sql = postgres(url!, { prepare: false, max: 1, onnotice: () => {} });

async function main() {
  const users = await sql<{ id: string; role: string }[]>`
    select id, role from public.users where phone = ${phone} and deleted_at is null limit 1`;
  if (users.length === 0) {
    console.log(`No account for ${phone} yet.`);
    console.log(`Open /login on the site, type this number, tap "Send code", then run this again.`);
    return;
  }
  const user = users[0];
  if (resetAuthenticator) {
    const removed = await sql`delete from public.staff_totp where user_id = ${user.id} returning user_id`;
    console.log(removed.length ? `Authenticator app removed for ${phone}. They can set it up again in /admin/security.` : `${phone} had no authenticator app.`);
    return;
  }
  if (user.role === role) {
    console.log(`${phone} is already ${role}.`);
  } else {
    await sql`update public.users set role = ${role}::user_role, updated_at = now() where id = ${user.id}`;
    console.log(`${phone} is now ${role} (was ${user.role}).`);
  }

  const codes = await sql<{ body: string | null; created_at: Date }[]>`
    select body, created_at from public.notifications
    where to_phone = ${phone} and template = 'otp_code' and status = 'mock'
      and created_at > now() - interval '10 minutes'
    order by created_at desc limit 1`;
  if (codes.length > 0) {
    const code = codes[0].body?.match(/\d{4,10}/)?.[0];
    console.log(`Latest login code (sent ${codes[0].created_at.toISOString()}): ${code ?? codes[0].body}`);
  } else {
    console.log(
      "No practice-mode login code in the last 10 minutes. Tap \"Send code\" on /login, then run this again. " +
        "If it still shows nothing, the Supabase login hook isn't reaching FaBraH (see docs/deploy-coolify.md step 5), " +
        "or WhatsApp is live and the code went to WhatsApp.",
    );
  }
  if (role !== "customer") console.log("After you sign in, open /admin.");
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

main()
  .catch((err) => {
    console.error((err as Error).message);
    process.exitCode = 1;
  })
  .finally(() => sql.end());
