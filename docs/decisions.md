# Decisions log

Assumptions and choices made while building FaBra. Newest at the bottom of each section.
Decisions marked **(approved)** were confirmed by the product owner on 16 Dec 2026.

## Spec conflicts resolved

1. **One shipping engine (approved).** §4.2 prices purchase freight from per-kg rates in `pricing_config`; §4.7 says there is one shipping engine. China purchases use the China→Ghana lane in `rate_cards` through `/lib/shipping`. `pricing_config` keeps only non-freight values.
2. **Duty lives in `duty_config` only (approved).** §4.2's `duty_estimate_pct[category]` is read from `duty_config` (country = GH). All seeded rates are unverified placeholders (`verified = false`).
3. **Quotes and orders have line items (approved).** Needed for the multi-seller cart in §8. `quotes` → `quote_items`, `orders` → `order_items`. The order carries the lifecycle status (§6); each `order_item` has its own buy status (`pending | purchased | out_of_stock | substitute_offered | substituted | refunded`). One quote converts to one order.
4. **BALANCE_DUE is a flag, not a state (approved).** `orders.balance_due_minor > 0` means a balance is due. Goods keep moving; READY_FOR_PICKUP → DELIVERED and OUT_FOR_DELIVERY are blocked until it is paid.
5. **OTP via Supabase Auth + Send SMS hook (approved).** Supabase generates and verifies codes and issues sessions; its Send SMS hook calls `/api/auth/send-sms-hook`, which verifies the Standard Webhooks signature and delivers the code with our `OtpSender` (WhatsApp authentication template by default, SMS fallback, mock in dev). Works the same locally and hosted.
6. **Local Supabase via the Supabase CLI (approved)**, not a hand-written docker compose file. `pnpm db:start` runs `supabase start` (Docker required).
7. **Performance budget.** Sentry, PostHog and the chat widget load after first paint. Measured at M1: Next.js 16 + React 19 framework chunks alone are ~180 KB gzipped on the home page (our own code is ~13 KB). The 150 KB target in §10 is below the framework baseline; M8 will measure with Lighthouse and report options (e.g. trimming client components, Preact is not supported by Next 16).
8. **Hosting cost.** Vercel Hobby forbids commercial use; production needs Vercel Pro.

## Technical choices (M1)

- **Next.js 16.5 (App Router, Turbopack).** `middleware.ts` is now `proxy.ts`. Cache Components is turned off for now because almost every screen depends on auth cookies; revisit for public SEO pages (`/ship/*`, `/ask`) in M7.5.
- **Serwist via `@serwist/turbopack`** instead of `@serwist/next` (the latter only supports webpack; Next 16 builds with Turbopack). The service worker is served from `/serwist/sw.js` by a route handler; offline fallback is `/~offline`. The SW is disabled in `next dev`.
- **shadcn/ui components are vendored by hand** in `components/ui` (same API and class conventions). The shadcn registry host was not reachable from the build environment; `components.json` is present so `pnpm dlx shadcn add <component>` works on a developer machine.
- **Drizzle owns the schema and migrations**, written to `supabase/migrations` with Supabase-style timestamps (`migrations.prefix = "supabase"`) so both `drizzle-kit migrate` and `supabase db reset` apply them. RLS policies are declared in the schema with `pgPolicy`; Supabase-specific objects (auth trigger, storage buckets, sequence start) live in custom SQL migrations.
- **Server code connects with the Postgres owner role** (bypasses RLS) and must scope customer queries by user id. RLS protects everything reachable with the public anon key; staff/admin pages use the server connection only. `tests/integration/rls.test.ts` checks the policies.
- **`public.users.id` = `auth.users.id`.** A trigger creates the profile row on sign-up with the phone in E.164.
- **Percentages are stored as basis points** (1% = 100) and money as integer minor units, both in `pricing_config` values and columns.
- **Order numbers** are a sequence starting at 100001, shown as `FB-100001`.
- **Rate limiting** uses a Postgres fixed-window table (`rate_limits`) so it works across serverless instances without Redis. OTP: 5 codes/hour per phone, 20/hour per IP, 10 verify attempts per 15 min.
- **Embedding size is 1536** (`knowledge_chunks.embedding`). If the M6 embedding model has a different size, a migration changes the column before any data exists.
- **Storage buckets** (`search-images`, `qc-photos`, `lead-photos`, `receipts`) are private with size and MIME limits; files are served by signed URLs.
- **Placeholder domain** `fabra.example` (for `phone@noemail.<domain>` emails) until a real domain is chosen; set `APP_EMAIL_DOMAIN`.

## M2

- **Shipping engine core built now** (`lib/shipping/engine.ts`): volumetric weight, chargeable weight with rounding, sea W/M rule, weight breaks, minimum charge, surcharges. China purchases price freight from the China→Ghana `rate_cards` rows (air = per kg, sea = LCL per CBM). M7.5 adds lane matching, presets, ranges and the public calculator on top.
- **Purchase freight without dimensions.** Marketplace listings rarely give box sizes, so air uses actual weight and sea estimates volume from weight with `default_cbm_per_kg`. Both are marked "estimate" and settled at the China warehouse.
- **Duty is value-weighted** across item categories when a cart mixes categories: `(goods + freight) × Σ(item value × category %) / Σ item value`. All seeded duty figures are `[VERIFY]` placeholders.
- **China domestic delivery is charged once per seller** (`china_delivery_default_cny_minor`).
- **Rounding.** Every conversion and percentage rounds up to the next pesewa; the total rounds up to the next GH₵1 and the difference is shown as a "Rounding" line so lines always add up to the total.
- **Anonymous quotes are allowed** (lower friction from shared links); payment needs sign-in. A quote made while signed in is only visible to that user; an anonymous quote is visible to anyone with its unguessable link and holds no personal data.
- **Restricted items** (e.g. medicines) are blocked from self-service quotes like prohibited items; batteries and liquids are allowed and add the rate card's special-cargo surcharge by air.
- **Price tiers** (1688 quantity breaks) describe the base price; a variant priced above the first tier keeps that premium at every tier.
- **Short links** (m.tb.cn, qr.1688.com, a.aliexpress.com, p.pinduoduo.com) are resolved server-side by following redirects, only ever to marketplace hosts (SSRF guard), max 5 hops, 5 s timeout.
- **Mock FX rates** (CNY→GHS 2.05, USD→GHS 14.80) are placeholders, not market rates. Rates are stored in `fx_rates` and each quote stores the exact rates it used.
- **Translation** of Chinese titles is deferred to M6 (needs the OpenRouter client); mock products already carry English titles, and the HTTP adapter will call the translator once it exists.

## M3

- **One order per quote.** Checkout turns a quote into an order in `AWAITING_PAYMENT` (event `QUOTED → AWAITING_PAYMENT`). Coming back to checkout reuses that order and opens a **new payment attempt** with a fresh reference (`FB-<order number>-<6 random chars>`), because Paystack references can't be reused. A paid order is never checked out again.
- **Never trust the redirect or the webhook body.** Both the webhook and the callback page call Paystack's Verify API and then `confirmPayment`, which checks the reference, the exact amount and the currency against our `payments` row before moving the order to `PAID`. Mismatches are logged and left for staff; the order doesn't move.
- **Webhook idempotency.** HMAC-SHA512 signature over the raw body (secret key), then one row per event in `webhook_events` (`provider + event:id`). An event already processed returns 200 "duplicate"; a processing error returns 500 so Paystack retries, and the unprocessed row is picked up again. `confirmPayment` is idempotent on its own as well (row lock on the payment).
- **Two attempts paid** (e.g. two tabs): the second is recorded as a successful payment plus an order event "Extra payment … received; refund it". Refunds are built in M7. If an older, smaller attempt is paid after the delivery choice changed, the order becomes `PAID` with the difference as `balance_due_minor`.
- **Mock checkout** (`/dev/checkout`, only when `PAYSTACK_MODE=mock` and dev tools are on) records the tester's choice and sends a signed webhook through the real handler in-process, so the mock path exercises signature, idempotency and verify.
- **Delivery fee.** Quotes are priced for pickup (free). Door delivery adds `delivery_fee_minor_by_region` (new `pricing_config` key, placeholder values: Greater Accra GH₵30, Ashanti GH₵45, other regions GH₵60), grossed up for the payment fee and rounded up to GH₵1. `orders.delivery_fee_minor` stores that grossed-up amount, so `total = quote total + delivery fee`.
- **Paystack email.** Customers sign in by phone; when no email is on file we send `<digits>@noemail.<APP_EMAIL_DOMAIN>` to Paystack (required field).
- **Anonymous quotes are claimed at checkout** by the signed-in customer; quotes owned by someone else 404.
- **Cart.** Items are stored per user with a display snapshot; prices are only ever computed when the cart is quoted (one quote for the whole cart so China delivery per seller and freight are shared). Items bought are removed from the cart when payment is confirmed.
- **Account deletion** (Data Protection Act): blocked while a paid order is still in progress. Otherwise unpaid orders are cancelled, cart and unused addresses deleted, addresses used by orders are stripped of details, the profile is anonymised (`phone = deleted:<id>`), and the Supabase Auth user is soft-deleted with the service-role key so the number can sign up again. Paid order and payment records are kept for accounting.
- **Data export** at `/profile/export`: JSON of profile, addresses, cart, quotes, orders, events, payments (without raw provider payloads) and notification metadata (no message bodies).
- **Not in M3:** WhatsApp order notifications (M5), expiring unpaid orders (Inngest, M5), refunds and balance payment links (M7), admin status changes (M4; `transitionOrder` is ready for it).

## M4

- **Admin access.** `/admin` is protected by the proxy (signed in) and by `requireStaff()` in the layout, on every page and inside every server action. The server uses the database owner connection (RLS bypass), so every admin query is explicit about what it reads. Only admins change roles, never their own; role changes are in the audit log.
- **Route groups.** Customer pages moved to `app/(app)` (mobile shell with bottom navigation); `app/admin` has its own desktop layout. URLs didn't change.
- **Statuses** change only through the state machine (`applyTransition`, row lock, `order_events`). Bulk updates apply per order and report the ones the state machine refuses. Staff notes and item changes are `order_events` rows whose status doesn't change; customers never see note text.
- **Purchases** are recorded per item in CNY fen (`purchases`), marking the item `purchased`. The order page shows quoted vs actually paid; margin reports come in M7.
- **QC photos** go through `sanitizeImage` (real format check with sharp, 8 MB cap, EXIF rotation applied then all metadata stripped, max 2000 px, re-encoded to WebP) and a `StorageService`: Supabase private bucket `qc-photos` in production, local disk in mock mode served by `/api/dev/files` with HMAC-signed expiring URLs. Customers see them on their order page through signed URLs.
- **Batches and freight balances.** A batch has one method (air or sea); only `QC_DONE` orders of that method can be added (→ `IN_BATCH`). Each order is weighed (sea also needs CBM). Freight is re-priced with the rate card and USD→GHS rate stored on the quote, so the customer only pays for extra weight, not FX moves. Within `weight_tolerance_bps` of the quoted chargeable amount (air compares scale weight before rounding) we absorb the difference; above it the full freight difference plus payment fee, rounded up to GH₵1, becomes `balance_due_minor`. **Schema change:** `shipment_items.balance_raised_minor` (+ `measured_at`) stores what each measurement raised, so re-weighing adjusts by the difference and removing an order from a batch takes its freight balance back off. Lighter parcels are not refunded automatically. A batch ships only when every order is weighed; on arrival `SHIPPED` orders move to `ARRIVED_GHANA` (orders put on hold in transit stay put).
- **Manual balance.** Staff can set an order's balance due with a reason (e.g. the seller raised the price). Paystack balance links come in M7.
- **Stuck orders** on the dashboard use per-status thresholds in `lib/admin/dashboard.ts` (e.g. PAID > 24 h, PURCHASING > 3 days) measured from the last event that entered the current status.
- **FX override** inserts a `source=manual` rate that new quotes use immediately; existing quotes keep their stored rates. The hourly refresh (M5) must not overwrite a recent manual rate.
- **Pricing config editing** validates each value with the same Zod schema the pricing engine uses, clears the placeholder flag and logs old/new values in `config_audit_log`. Prohibited items, pickup points, FX overrides and role changes are logged the same way.
- **Purchasing partner** per order (`manual` default, `api` skeleton). Choosing `api` submits the order to the partner and stores its id.
- **Seed admin on real Supabase:** GoTrue fails on NULL token columns, so the seed fills those (and the phone provider metadata) for the seeded admin when the columns exist.
- **Deferred:** conversation viewer and support tickets (M6, with the assistant), refunds and balance payment links, reports and CSV export (M7), rate cards, presets, duty and leads (M7.5).

## M5

- **Status → template mapping.** Every status a customer cares about sends one utility template (table in `docs/whatsapp-templates.md`). The spec's `order_received` is used for "arrived at our China warehouse" (`AT_CHINA_WAREHOUSE`); payment is `payment_confirmed`. Internal steps (`PURCHASING`, `IN_BATCH`, `CUSTOMS_CLEARED`, holds) send nothing, to keep WhatsApp spend down. Templates carry a dynamic URL button to the order page.
- **Publish after commit (outbox-lite).** `applyTransition` registers an `afterCommit` callback; all callers use `runTx`, so an update is only published if the status change committed. Payloads hold ids only; the job re-reads the order. If publishing itself fails the error is logged (the change is never rolled back for a message).
- **Two job modes.** `JOBS_MODE=inline` (default; local dev and tests) runs the job right after commit and marks the notification failed on error. `JOBS_MODE=inngest` sends the event to Inngest: queue step then deliver step with 5 retries; when retries are spent the notification is marked `failed` (shows on the dashboard's "WhatsApp failures" tile and on the admin order page). Inngest functions live in `/inngest`, served at `/api/inngest`.
- **Delivery is idempotent.** `notifications` rows are created `queued`; delivery only acts on `queued` rows, so a retried step can't double-send. Opted-out or deleted customers get no row.
- **Status callbacks** (`/api/webhooks/whatsapp`): X-Hub-Signature-256 over the raw body, then statuses move forward only (queued → sent → delivered → read; failed only from queued/sent), so late or repeated callbacks are harmless. Inbound customer messages are only counted until the WhatsApp agent (M9). In mock mode fixed mock secrets are used so the endpoint can be tested.
- **Quote expiry** (cron every 15 min): one `quote_expiring` reminder per quote when ≤ 2 h remain (only for signed-in owners and quotes that lived longer than 2 h), de-duplicated by the quote id stored in the notification params. Expired quotes become `expired`. Orders still `AWAITING_PAYMENT` are cancelled **30 minutes after** their quote expired, because a Paystack payment can still be confirming; a payment that lands after cancellation is kept as an "extra payment, refund it" event (M3 rule).
- **FX refresh** (hourly cron) skips any pair with a manual rate set in the last 24 hours.
- **Receipts.** One PDF per successful payment (pdf-lib, A4, standard fonts so amounts read "GHS" because the cedi sign isn't in those fonts; Chinese characters in titles are replaced). `/receipts/<reference>` opens with an HMAC-signed link (`RECEIPT_LINK_SECRET`, sent in `payment_confirmed`), or for the signed-in owner and staff; anything else is a 404. Not cached, not indexed.

