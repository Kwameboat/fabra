import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/lib/env";
import * as schema from "./schema";

/**
 * Server-side database connection (Drizzle). This connects as the database owner and
 * bypasses RLS, so every query that serves a customer MUST filter by their user id.
 * RLS still protects any access made with the public anon key.
 */
const globalForDb = globalThis as unknown as { __fabraSql?: postgres.Sql };

const client =
  globalForDb.__fabraSql ??
  postgres(env().DATABASE_URL, {
    // Supabase's transaction pooler does not support prepared statements.
    prepare: false,
    max: 5,
  });
if (process.env.NODE_ENV !== "production") globalForDb.__fabraSql = client;

export const db = drizzle(client, { schema });
export type Db = typeof db;
export { schema };
