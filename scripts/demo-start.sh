#!/usr/bin/env bash
# Starts a full FaBraH demo in mock mode: local Supabase (database + phone login), seed data, and the
# app on port 3000. Used by the Codespaces dev container; also works on any Linux box with Docker.
# Real keys are never used: payments, WhatsApp, products, FX and the assistant are all mocks.
set -euo pipefail
cd "$(dirname "$0")/.."
LOG=/tmp/fabra-demo.log
: > "$LOG"
say() { echo "[fabra-demo] $*" | tee -a "$LOG"; }

# Public address of the app: the Codespaces forwarded URL, or localhost elsewhere.
if [ -n "${CODESPACE_NAME:-}" ] && [ -n "${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-}" ]; then
  HOST="${CODESPACE_NAME}-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}"
  APP_URL="https://${HOST}"
else
  HOST="localhost:3000"
  APP_URL="http://localhost:3000"
fi

# Hook secret shared by Supabase Auth and the app; kept across restarts.
SECRET_FILE=.data/demo-hook-secret
mkdir -p .data
[ -s "$SECRET_FILE" ] || echo "v1,whsec_$(openssl rand -base64 32)" > "$SECRET_FILE"
export SEND_SMS_HOOK_SECRET="$(cat "$SECRET_FILE")"

say "Starting local Supabase (first time takes a few minutes)…"
pnpm exec supabase start -x studio,imgproxy,mailpit,edge-runtime,logflare,vector,supavisor,realtime >> "$LOG" 2>&1
eval "$(pnpm exec supabase status -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY|DB_URL)=')"

# .env.local: every setting from .env.example (all mocks), with the demo values on top.
set_env() {
  local key="$1" value="$2"
  if grep -q "^${key}=" .env.local; then
    grep -v "^${key}=" .env.local > .env.local.tmp && mv .env.local.tmp .env.local
  fi
  printf '%s=%s\n' "$key" "$value" >> .env.local
}
cp .env.example .env.local
set_env APP_URL "$APP_URL"
set_env DEV_TOOLS true
set_env SERVER_ACTIONS_ALLOWED_ORIGINS "$HOST"
set_env NEXT_PUBLIC_SUPABASE_URL "$API_URL"
set_env NEXT_PUBLIC_SUPABASE_ANON_KEY "$ANON_KEY"
set_env SUPABASE_SERVICE_ROLE_KEY "$SERVICE_ROLE_KEY"
set_env DATABASE_URL "$DB_URL"
set_env SEND_SMS_HOOK_SECRET "$SEND_SMS_HOOK_SECRET"

say "Loading sample data…"
DATABASE_URL="$DB_URL" pnpm db:seed >> "$LOG" 2>&1

# Build once per code version and address.
STAMP="$(git rev-parse HEAD 2>/dev/null || echo none) $HOST"
if [ ! -f .next/BUILD_ID ] || [ "$(cat .data/demo-build-stamp 2>/dev/null)" != "$STAMP" ]; then
  say "Building the app (about 3 minutes)…"
  pnpm build >> "$LOG" 2>&1
  echo "$STAMP" > .data/demo-build-stamp
fi

pkill -f "next start" 2>/dev/null || true
nohup pnpm start -p 3000 >> "$LOG" 2>&1 &
for _ in $(seq 1 60); do
  if curl -fsS -o /dev/null http://localhost:3000/; then
    say "FaBraH is running at $APP_URL (sign-in codes appear at $APP_URL/dev/inbox)"
    exit 0
  fi
  sleep 2
done
say "The app didn't start. See $LOG"
exit 1
