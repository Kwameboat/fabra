import "server-only";
import { desc, eq, ilike, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";

export async function listCustomers(q?: string) {
  const digits = q?.replace(/\D/g, "").replace(/^0/, "");
  const term = q?.trim();
  return db
    .select({
      user: schema.users,
      orders: db.$count(schema.orders, eq(schema.orders.userId, schema.users.id)),
    })
    .from(schema.users)
    .where(term ? or(digits ? ilike(schema.users.phone, `%${digits}%`) : undefined, ilike(schema.users.name, `%${term}%`)) : undefined)
    .orderBy(desc(schema.users.createdAt))
    .limit(200);
}

export async function getCustomer(id: string) {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, id));
  if (!user) return null;
  const [orders, addresses] = await Promise.all([
    db.select().from(schema.orders).where(eq(schema.orders.userId, id)).orderBy(desc(schema.orders.createdAt)),
    db.select().from(schema.addresses).where(eq(schema.addresses.userId, id)),
  ]);
  return { user, orders, addresses };
}
