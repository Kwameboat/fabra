import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./lib/db/schema.ts",
  // Drizzle writes Supabase-style timestamped files so `supabase db reset` applies them too.
  out: "./supabase/migrations",
  dialect: "postgresql",
  migrations: { prefix: "supabase" },
  // Supabase manages anon/authenticated/service_role itself.
  entities: { roles: { provider: "supabase" } },
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
  },
  strict: true,
  verbose: true,
});
