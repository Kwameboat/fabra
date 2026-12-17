/**
 * Applies every SQL file in supabase/migrations to DATABASE_URL, in filename order, once each.
 *   pnpm db:deploy
 *
 * For hosted Supabase (Coolify, VPS, anywhere without the Supabase CLI). Applied files are
 * recorded in supabase_migrations.schema_migrations, the same table `supabase db push` uses,
 * so the two can be mixed later. Each file runs in its own transaction; safe to re-run.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const dir = path.join(process.cwd(), "supabase", "migrations");
const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} });

async function main() {
  await sql.unsafe(`
    create schema if not exists supabase_migrations;
    create table if not exists supabase_migrations.schema_migrations (
      version text primary key,
      statements text[],
      name text
    );
  `);
  const applied = new Set((await sql<{ version: string }[]>`select version from supabase_migrations.schema_migrations`).map((r) => r.version));

  const files = (await readdir(dir)).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
  let count = 0;
  for (const file of files) {
    const [version, ...rest] = file.replace(/\.sql$/, "").split("_");
    if (applied.has(version)) continue;
    const body = await readFile(path.join(dir, file), "utf8");
    process.stdout.write(`Applying ${file}… `);
    await sql.begin(async (tx) => {
      await tx.unsafe("set local search_path = public, extensions");
      await tx.unsafe(body);
      await tx`insert into supabase_migrations.schema_migrations (version, name) values (${version}, ${rest.join("_")})`;
    });
    console.log("done");
    count++;
  }
  console.log(count ? `Applied ${count} migration(s).` : "Database is already up to date.");
}

main()
  .catch((err) => {
    console.error("\nMigration failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => sql.end());
