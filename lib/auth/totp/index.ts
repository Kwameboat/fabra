import "server-only";
import { and, eq, gt, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { BRAND } from "@/lib/brand";
import { db, schema } from "@/lib/db";
import { open, seal } from "@/lib/auth/vault";
import { generateTotpSecret, otpauthUri, verifyTotp } from "./core";

const STAFF_ROLES = ["staff", "admin"] as const;
/** How long Supabase's own code is kept for an authenticator sign-in. Supabase still enforces its own expiry. */
const RELAY_MINUTES = 10;

export async function getTotpStatus(userId: string): Promise<"off" | "pending" | "on"> {
  const [row] = await db.select({ enabledAt: schema.staffTotp.enabledAt }).from(schema.staffTotp).where(eq(schema.staffTotp.userId, userId));
  if (!row) return "off";
  return row.enabledAt ? "on" : "pending";
}

/** Starts (or restarts) set-up: a fresh secret, not active until confirmed with a code. Refused once active. */
export async function startTotpSetup(userId: string, account: string): Promise<{ secret: string; uri: string } | null> {
  if ((await getTotpStatus(userId)) === "on") return null;
  const secret = generateTotpSecret();
  await db
    .insert(schema.staffTotp)
    .values({ userId, secretEnc: seal(secret) })
    .onConflictDoUpdate({ target: schema.staffTotp.userId, set: { secretEnc: seal(secret), lastStep: 0, updatedAt: new Date() } });
  return { secret, uri: otpauthUri(secret, account, BRAND.name) };
}

/** The pending secret again (page reload during set-up). */
export async function pendingTotpSetup(userId: string, account: string): Promise<{ secret: string; uri: string } | null> {
  const [row] = await db
    .select({ secretEnc: schema.staffTotp.secretEnc })
    .from(schema.staffTotp)
    .where(and(eq(schema.staffTotp.userId, userId), isNull(schema.staffTotp.enabledAt)));
  if (!row) return null;
  const secret = open(row.secretEnc);
  return { secret, uri: otpauthUri(secret, account, BRAND.name) };
}

/** Checks a code against the user's secret and records the step. `requireEnabled` false = set-up confirmation. */
async function checkAndConsume(userId: string, code: string, requireEnabled: boolean): Promise<boolean> {
  const [row] = await db.select().from(schema.staffTotp).where(eq(schema.staffTotp.userId, userId));
  if (!row || (requireEnabled && !row.enabledAt)) return false;
  const step = verifyTotp(open(row.secretEnc), code, { lastStep: row.lastStep });
  if (step === null) return false;
  // Only one request can move last_step past this step: a code can't be used twice, even at once.
  const updated = await db
    .update(schema.staffTotp)
    .set({ lastStep: step, enabledAt: row.enabledAt ?? new Date(), updatedAt: new Date() })
    .where(and(eq(schema.staffTotp.userId, userId), lt(schema.staffTotp.lastStep, step)))
    .returning({ userId: schema.staffTotp.userId });
  return updated.length === 1;
}

export async function confirmTotpSetup(userId: string, code: string): Promise<boolean> {
  return checkAndConsume(userId, code, false);
}

/** Turning it off needs a current code, so a borrowed signed-in session can't remove it silently. */
export async function disableTotp(userId: string, code: string): Promise<boolean> {
  if (!(await checkAndConsume(userId, code, true))) return false;
  await db.delete(schema.staffTotp).where(eq(schema.staffTotp.userId, userId));
  return true;
}

async function staffWithTotp(phone: string): Promise<string | null> {
  const [row] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .innerJoin(schema.staffTotp, eq(schema.staffTotp.userId, schema.users.id))
    .where(
      and(
        eq(schema.users.phone, phone),
        inArray(schema.users.role, [...STAFF_ROLES]),
        isNull(schema.users.deletedAt),
        isNotNull(schema.staffTotp.enabledAt),
      ),
    );
  return row?.id ?? null;
}

/**
 * Called by the Send SMS hook. For staff with an authenticator, keeps Supabase's code (encrypted)
 * so they can sign in with the authenticator instead. Returns true when kept.
 */
export async function keepStaffLoginCode(phone: string, supabaseCode: string): Promise<boolean> {
  if (!(await staffWithTotp(phone))) return false;
  const expiresAt = new Date(Date.now() + RELAY_MINUTES * 60_000);
  await db
    .insert(schema.staffLoginRelay)
    .values({ phone, codeEnc: seal(supabaseCode), expiresAt })
    .onConflictDoUpdate({ target: schema.staffLoginRelay.phone, set: { codeEnc: seal(supabaseCode), expiresAt } });
  await db.delete(schema.staffLoginRelay).where(lt(schema.staffLoginRelay.expiresAt, sql`now()`));
  return true;
}

/**
 * Login page: if `code` is this staff member's current authenticator code, returns Supabase's kept
 * code for the phone (used once, then deleted). Otherwise null, and the code is tried as a normal code.
 */
export async function exchangeAuthenticatorCode(phone: string, code: string): Promise<string | null> {
  const userId = await staffWithTotp(phone);
  if (!userId) return null;
  const [relay] = await db
    .select()
    .from(schema.staffLoginRelay)
    .where(and(eq(schema.staffLoginRelay.phone, phone), gt(schema.staffLoginRelay.expiresAt, sql`now()`)));
  if (!relay) return null;
  if (!(await checkAndConsume(userId, code, true))) return null;
  await db.delete(schema.staffLoginRelay).where(eq(schema.staffLoginRelay.phone, phone));
  return open(relay.codeEnc);
}
