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
