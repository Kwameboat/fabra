# Security review (M8)

Reviewed 16 Dec 2026 against the codebase at the M8 commit. Re-run this list before launch and after any change to auth, payments or the database.

## Summary

No high-severity findings open. One medium finding (client roles could write some columns through the Supabase REST API) was fixed in this milestone. Items marked **Before launch** are in `docs/go-live-checklist.md`.

## Authentication and sessions

- Phone OTP through Supabase Auth; codes are delivered by our Send SMS hook (Standard Webhooks signature, constant-time compare, `SEND_SMS_HOOK_SECRET`).
- OTP rate limits: 5 sends per phone and 20 per IP per hour, 10 verify attempts per phone per 15 minutes.
- Post-login redirects go through `safeNext` (same-site relative paths only), so no open redirect.
- `proxy.ts` refreshes the session cookie and guards `/admin`, `/orders`, `/profile`, `/cart`, `/checkout`. Every admin page and server action also checks the role on the server (`requireStaff`); money actions (refunds, credit) also check for the `admin` role.

## Database (Supabase)

- RLS is on for every table in `public`. Customers read only their own rows; config tables are public read only where meant to be (pickup points, prohibited items, presets, published KB).
- **Fixed:** the `anon` and `authenticated` roles kept Supabase's default INSERT/UPDATE/DELETE grants. RLS stopped most of it, but a signed-in customer could change their own `phone` or `deleted_at` through PostgREST. Migration `20261216213000_restrict_client_writes.sql` revokes client writes on every public table and grants back only `users(name, email, whatsapp_opt_in)` and own `addresses` / `cart_items`. Default privileges for future tables no longer include writes. Tests: `tests/integration/rls.test.ts`.
- The app itself writes only from the server through Drizzle; the browser never gets the service role key.
- Status changes go through the order state machine (`applyTransition`) inside a transaction; money columns are integer minor units.

## Payments and webhooks

- Paystack webhook: HMAC SHA512 over the raw body, constant-time compare, then the transaction is **verified with Paystack's API** before an order is marked paid; amount and currency must match the payment row.
- WhatsApp webhook: `X-Hub-Signature-256` check, verify-token handshake.
- All webhooks are idempotent through `webhook_events` (unique provider + event id) and idempotent state changes.
- Refund webhooks are matched to a pending refund of the same transaction and amount; finalising is idempotent.
- Signed links (receipts, lead pay pages) use HMAC with `RECEIPT_LINK_SECRET` (required in production: signing throws without it).

## Web

- Headers (`next.config.ts`): Content-Security-Policy, HSTS (2 years, subdomains), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` + `frame-ancestors 'none'`, `Cross-Origin-Opener-Policy: same-origin`, a restrictive `Permissions-Policy`.
- CSP allows scripts from self and PostHog only. `'unsafe-inline'` is still needed for Next.js inline bootstrap scripts (nonces would force every page to be dynamic). Forms may post only to self and Paystack checkout. Images allow any https source because product photos come from marketplace CDNs.
- CSRF: server actions are protected by Next.js (Origin check). JSON/multipart route handlers that change state (`/api/chat*`, `/api/ship/leads`) reject cross-origin requests with `isSameOrigin`. Webhooks are authenticated by signature instead.
- Uploads: 8 MB limit, type sniffed by `sharp`, re-encoded (strips EXIF/GPS and anything hidden in the file), stored in private buckets, served through short-lived signed URLs. Upload and lead endpoints are rate limited.
- Data export and account deletion are rate limited / guarded; deletion is blocked while the customer has store credit.

## AI assistant

- Tools run with the caller's identity: order tools only see the signed-in customer's orders; payment links are created only for their own orders. Guests get read-only tools.
- Per-minute and per-day message limits for guests and users; a global daily AI spend cap; usage logged in `ai_usage`.
- Prompt injection: tool results and web content are passed as data, the only payment tool creates a Paystack link for the customer's own order (no refunds, credit or status changes), and hand-off to staff is the fallback.

## Secrets and logging

- No real keys in the repo; `.env.example` lists every variable with placeholders (checked by a unit test). `lib/env.ts` validates env at start-up.
- Sentry strips request bodies, cookies and headers before sending (`beforeSend`); PostHog has autocapture and session recording off, and events carry ids, not phone numbers.

## Dependencies (`pnpm audit`, 16 Dec 2026)

- 0 high/critical. `semver` was pinned to a fixed version.
- 5 moderate, none reachable in production:
  - `glob` / `minimatch` under `inngest > @opentelemetry/... > gcp-metadata > gaxios > rimraf`: only used by a cleanup helper that never runs in our functions. Will clear when Inngest updates its OpenTelemetry deps.
  - `esbuild` under `drizzle-kit`: affects its dev server only; drizzle-kit is a dev tool.

## Open items (accepted for now)

- CSP keeps `'unsafe-inline'` for scripts (see above).
- Rate limits live in Postgres (`rate_limits`); fine for launch traffic, move to Redis/Upstash if traffic grows.
- No WAF; Vercel's platform DDoS protection only. Consider Vercel Firewall rules for `/api/webhooks/*` and the login page at launch.
