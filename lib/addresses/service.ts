import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { AddressInput } from "./schema";

export type Address = typeof schema.addresses.$inferSelect;

export async function listAddresses(userId: string): Promise<Address[]> {
  return db.select().from(schema.addresses).where(eq(schema.addresses.userId, userId)).orderBy(desc(schema.addresses.isDefault), asc(schema.addresses.createdAt));
}

/** Adds an address; the first one (or one marked default) becomes the default. */
export async function createAddress(userId: string, input: AddressInput, makeDefault = false): Promise<Address> {
  return db.transaction(async (tx) => {
    const existing = await tx.select({ id: schema.addresses.id }).from(schema.addresses).where(eq(schema.addresses.userId, userId)).limit(1);
    const isDefault = makeDefault || existing.length === 0;
    if (isDefault) await tx.update(schema.addresses).set({ isDefault: false }).where(eq(schema.addresses.userId, userId));
    const [row] = await tx.insert(schema.addresses).values({ ...input, userId, isDefault }).returning();
    return row!;
  });
}

export async function setDefaultAddress(userId: string, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [own] = await tx.select({ id: schema.addresses.id }).from(schema.addresses).where(and(eq(schema.addresses.id, id), eq(schema.addresses.userId, userId)));
    if (!own) return;
    await tx.update(schema.addresses).set({ isDefault: false }).where(eq(schema.addresses.userId, userId));
    await tx.update(schema.addresses).set({ isDefault: true }).where(eq(schema.addresses.id, id));
  });
}

/** Deletes an address unless an order still points at it. Returns false if it's in use. */
export async function deleteAddress(userId: string, id: string): Promise<boolean> {
  const [used] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.addressId, id)).limit(1);
  if (used) return false;
  await db.delete(schema.addresses).where(and(eq(schema.addresses.id, id), eq(schema.addresses.userId, userId)));
  return true;
}
