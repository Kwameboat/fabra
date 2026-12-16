import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { runTx, type Tx } from "@/lib/db/tx";

/**
 * Store credit is a ledger: + rows are credit granted (refund to credit, goodwill), − rows are
 * credit used. The balance is the sum. Every change locks the customer's users row first, so two
 * checkouts can't spend the same credit.
 */
export async function lockCredits(tx: Tx, userId: string): Promise<number> {
  await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId)).for("update");
  return creditBalance(userId, tx);
}

export async function creditBalance(userId: string, q: Pick<Tx, "select"> = db): Promise<number> {
  const [row] = await q
    .select({ total: sql<string>`coalesce(sum(${schema.credits.amountMinor}), 0)` })
    .from(schema.credits)
    .where(eq(schema.credits.userId, userId));
  return Number(row?.total ?? 0);
}

export async function addCredit(tx: Tx, entry: { userId: string; amountMinor: number; reason: string; orderId?: string | null; createdBy?: string | null }) {
  if (!Number.isSafeInteger(entry.amountMinor) || entry.amountMinor === 0) throw new Error("Invalid credit amount");
  await tx.insert(schema.credits).values({ userId: entry.userId, amountMinor: entry.amountMinor, reason: entry.reason, orderId: entry.orderId ?? null, createdBy: entry.createdBy ?? null });
}

export async function creditHistory(userId: string) {
  return db.select().from(schema.credits).where(eq(schema.credits.userId, userId)).orderBy(desc(schema.credits.createdAt));
}

/** Admin adjustment (goodwill credit, or a negative correction that can't take the balance below 0). */
export async function adjustCredit(userId: string, amountMinor: number, reason: string, staffId: string) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor === 0) throw new CreditError("Enter an amount (negative to remove credit).");
  if (!reason.trim()) throw new CreditError("Give a reason.");
  await runTx(async (tx) => {
    const balance = await lockCredits(tx, userId);
    if (balance + amountMinor < 0) throw new CreditError(`The customer only has ${(balance / 100).toFixed(2)} GHS credit.`);
    await addCredit(tx, { userId, amountMinor, reason: reason.trim(), createdBy: staffId });
    await tx.insert(schema.configAuditLog).values({ tableName: "credits", recordKey: userId, oldValue: { balanceMinor: balance }, newValue: { balanceMinor: balance + amountMinor, reason: reason.trim() }, changedBy: staffId });
  });
}

export class CreditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CreditError";
  }
}
