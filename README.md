# FaBraH

**Anything, anywhere. We bring it.** ("Fa bra" is Twi for "bring it".)

FaBraH is a mobile-first PWA for Ghana: paste a link (or a photo) of a product on 1688, Taobao, Tmall, Pinduoduo or AliExpress, get an all-in price in cedis, pay with MoMo or card through Paystack, and get every update on WhatsApp. It also has a public shipping cost calculator and FaBraH Assistant, an AI helper for shipping and trade questions.

> Status: **Milestone M9** (Ghana duty and taxes loaded from GRA's published rates, with VAT/NHIL/GETFund charged on CIF plus duty, and a daily watcher of the official GRA pages that puts any rate change up for staff approval in `/admin/shipping/duty`. Plus: product data from Elim with OTAPI as fallback; orders can be sent to Elim or BuyEasy to buy automatically, with a price check before paying and Elim webhooks moving orders to Bought. Plus: customers can message the FaBraH WhatsApp number and the assistant answers with the same tools as the app: link quotes, payment links, order status, shipping estimates, hand-off to staff, who can reply from `/admin`. Plus M8: hardening: coverage thresholds on the money logic, lazy-loaded Sentry and PostHog, home page under the 150 KB JS budget, Lighthouse 93 to 97 performance and 100 accessibility on mobile, CSP and security headers, tighter database grants, security review and go-live checklist. Plus M7.5: shipping estimator: `/ship` calculator for any origin to Ghana with item presets, price ranges per method, shareable estimates, firm-quote leads with WhatsApp quotes and Paystack payment links, rate cards with CSV import/export, duty config, assistant tools. Plus M7: refunds to MoMo/card or store credit with Paystack refund webhooks, balance payments, store credit at checkout, margin and AI spend reports with CSV export. Plus M6: FaBraH Assistant: in-app chat and `/ask` with tools for products, quotes, payment links, order status and hand-off to staff; photo search; knowledge base with hybrid pgvector + full-text search and 30 draft articles; admin Assistant area and support tickets; evals. Plus M5: WhatsApp updates on every order status change through Inngest or inline jobs, delivery-status webhook, quote expiry reminders and FX refresh crons, PDF receipts; plus M4: staff admin panel at `/admin`: dashboard, order queue with bulk status changes, order detail with purchases and QC photos, shipment batches with weighing and automatic freight balances, pricing/FX/prohibited items/pickup points with an audit log, customers). See the plan in `docs/decisions.md` and the milestone list below.

## Run it locally (mocks, no real keys)

Requires Node 22+, pnpm 10+ and Docker (for local Supabase).

```bash
pnpm install
cp .env.example .env.local
echo "SEND_SMS_HOOK_SECRET=v1,whsec_$(openssl rand -base64 32)" >> .env.local
export $(grep SEND_SMS_HOOK_SECRET .env.local)   # supabase/config.jsonc reads it too
pnpm db:start            # starts Supabase in Docker and applies migrations; prints API URL + anon key
#   -> copy "anon key" into NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local
pnpm db:seed             # placeholder pricing config, pickup points, admin user (+233200000001)
pnpm dev                 # http://localhost:3000
```

Sign in with any Ghanaian number: the code appears in the **dev WhatsApp inbox** at http://localhost:3000/dev/inbox. The same page lets you write to FaBraH on WhatsApp as a customer and see the assistant's reply.

Try a quote: paste `https://detail.1688.com/offer/624596478123.html` on the home page (or any valid 1688/Taobao/Tmall/Pinduoduo/AliExpress product link; the mock catalogue returns a stand-in product for unknown ids).

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` / `pnpm build` / `pnpm start` | Next.js |
| `pnpm typecheck`, `pnpm lint` | TypeScript (strict) and ESLint |
| `pnpm test`, `pnpm test:coverage` | Vitest unit + integration tests |
| `pnpm test:e2e` | Playwright (builds and starts the app) |
| `pnpm db:generate` | Generate a migration from `lib/db/schema.ts` |
| `pnpm db:migrate` / `pnpm db:reset` | Apply migrations (Drizzle) / reset local Supabase |
| `pnpm db:seed` | Seed placeholder data |
| `pnpm brand:assets` | Regenerate logo lockups, PWA icons and favicon from the master SVG |

DB integration tests (RLS, checkout/payments/webhooks) run when `TEST_DATABASE_URL` points at a Postgres with pgvector prepared by `scripts/db-test-setup.sh`.

## Switching integrations to live

| Integration | Mock (default) | Live |
| --- | --- | --- |
| WhatsApp + OTP | `WHATSAPP_MODE=mock` → `/dev/inbox` | `WHATSAPP_MODE=live` + `WHATSAPP_*` vars, all templates approved by Meta (`docs/whatsapp-templates.md`); webhook URL `https://<app>/api/webhooks/whatsapp` with `WHATSAPP_VERIFY_TOKEN`, subscribed to `messages` |
| Background jobs | `JOBS_MODE=inline` (runs right after the change, no crons) | `JOBS_MODE=inngest` + `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY`; sync `https://<app>/api/inngest` in Inngest Cloud. Locally: `npx inngest-cli@latest dev` with `JOBS_MODE=inngest` |
| Receipts | dev signing secret | `RECEIPT_LINK_SECRET` (random, keep stable) |
| AI assistant | `AI_MODE=mock` (offline rules + hashed embeddings) | `AI_MODE=openrouter` + `OPENROUTER_API_KEY` (models in `.env.example`), then `pnpm kb:reindex`. Optional `AI_WEB_TOOLS=true`. Evals: `pnpm eval:assistant` or the Assistant evals workflow (secret `OPENROUTER_API_KEY`) |
| Product catalogue | `CATALOG_PROVIDER=mock` | `CATALOG_PROVIDER=elim` + `ELIM_API_URL`, `ELIM_API_KEY`, optionally `CATALOG_FALLBACK=otapi` + `OTAPI_INSTANCE_KEY` (see `docs/buying-and-catalogue-partners.md`) |
| Exchange rates | `FX_PROVIDER=mock` (placeholder rates) | `FX_PROVIDER=http` + `FX_API_URL` (+ `FX_API_KEY`) |
| Payments | `PAYSTACK_MODE=mock` → `/dev/checkout` (success/fail buttons) | `PAYSTACK_MODE=live` + `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`; webhook URL `https://<app>/api/webhooks/paystack` in the Paystack dashboard |
| File storage | `STORAGE_MODE=mock` → files in `.data/storage` | `STORAGE_MODE=supabase` + `SUPABASE_SERVICE_ROLE_KEY` (private buckets from the migrations) |
| Purchasing partner | `PARTNER_DEFAULT=manual` (admin queue) | Elim (`ELIM_*`, webhook `https://<app>/api/webhooks/elim`) or BuyEasy (`BUYEASY_*`), plus the `CHINA_WAREHOUSE_*` address; staff choose per order in `/admin` |
| Error tracking | off (no DSN) | `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_ENVIRONMENT`; loads after the page is idle |
| Product analytics | off (no key) | `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST` (EU cloud); no autocapture or recordings |
| Live shipping prices | off: estimates use rate cards | `LIVE_CARRIER_RATES=true` + DHL Express (`DHL_EXPRESS_*`) and/or SeaRates (`SEARATES_*`); partner forwarder sheet via `FORWARDER_SHEET_URL` (see `docs/shipping-rate-sources.md`) |
| Supabase Send SMS hook | local hook URL in `supabase/config.jsonc` | Dashboard → Authentication → Hooks → Send SMS → HTTPS `https://<app>/api/auth/send-sms-hook`, same secret as `SEND_SMS_HOOK_SECRET` |



## Milestones

- [x] **M1** Scaffold, tooling, CI, DB schema + migrations + RLS, phone OTP (mock sender), PWA shell
- [x] **M2** Catalogue (mock provider + URL parser), product page, pricing engine + quotes
- [x] **M3** Paystack, orders, state machine, cart/checkout
- [x] **M4** Admin panel
- [x] **M5** WhatsApp notifications via Inngest, receipts
- [x] **M6** OpenRouter wrapper, agent chat, FaBraH Assistant
- [x] **M7** Refunds, balance payments, credits, reports
- [x] **M7.5** Global shipping estimator
- [x] **M8** Hardening, docs, go-live checklist
- [x] **M9** WhatsApp inbound agent, catalogue adapters (Elim, OTAPI), buying partners (Elim, BuyEasy)

## Docs

- `docs/architecture.md`: system diagram and folder map
- `docs/decisions.md`: assumptions and spec conflicts resolved
- `docs/whatsapp-templates.md`: templates to submit to Meta
- `docs/security-review.md`: M8 security review and accepted risks
- `docs/go-live-checklist.md`: everything to do before launch
- `docs/shipping-rate-sources.md`: live carrier prices and the forwarder rate sheet for the estimator
- `docs/buying-and-catalogue-partners.md`: which buying agents and product-data APIs we chose, and what to sign up for
