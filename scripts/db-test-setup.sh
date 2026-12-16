#!/usr/bin/env bash
# Applies the Supabase stub + all migrations to a plain Postgres (with pgvector) for integration tests.
# Usage: TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/fabra_test scripts/db-test-setup.sh
set -euo pipefail
: "${TEST_DATABASE_URL:?set TEST_DATABASE_URL}"
psql "$TEST_DATABASE_URL" -q -v ON_ERROR_STOP=1 -f tests/db/supabase-stub.sql
for f in supabase/migrations/*.sql; do
  psql "$TEST_DATABASE_URL" -q -v ON_ERROR_STOP=1 -c "set search_path = public, extensions" -f "$f"
done

if [ "${SKIP_SEED:-}" != "1" ]; then
  DATABASE_URL="$TEST_DATABASE_URL" pnpm -s db:seed
fi
echo "Test database ready."
