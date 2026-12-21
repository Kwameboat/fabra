# Go-live checklist

Tick every line before switching DNS to production. Owner in brackets; "Ops" = whoever runs FaBra day to day.

## Accounts and verification (start early: these take days)

- [ ] **Paystack**: business verified, live mode enabled for GHS, MoMo (MTN, Telecel, AirtelTigo) and cards switched on. Set `PAYSTACK_MODE=live`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`. Webhook URL `https://<domain>/api/webhooks/paystack`. Make one real GHS 1 payment and refund it. (Ops)
- [ ] **Meta / WhatsApp**: Business verification done, display name approved, phone number registered on the Cloud API with a permanent system-user token. Follow `docs/whatsapp-login.md` for login codes. Submit and get approval for **every** template in `docs/whatsapp-templates.md` (including `otp_code` as an Authentication template and `shipping_quote`). Set `WHATSAPP_MODE=live` and `WHATSAPP_*`; webhook `https://<domain>/api/webhooks/whatsapp` subscribed to `messages` (delivery statuses and customer messages; the assistant answers customers, so `JOBS_MODE=inngest` must be on). Send a test message from a staff phone and check the reply and the conversation in `/admin/assistant`. (Ops)
- [ ] **Supabase** (paid plan, EU region): Send SMS hook pointed at `https://<domain>/api/auth/send-sms-hook` with `SEND_SMS_HOOK_SECRET`; phone provider enabled; site URL and redirect URLs set to the domain; daily backups + point-in-time recovery on; migrations applied (`supabase db push`); storage buckets present and private. (Dev)
- [ ] **Vercel Pro** project, production env vars set from `.env.example` (no `DEV_TOOLS`, `NODE_ENV=production`). (Dev)
- [ ] **Inngest**: production app synced at `https://<domain>/api/inngest`, `JOBS_MODE=inngest`, event + signing keys set; crons (quote expiry, FX refresh) visible. (Dev)
- [ ] **OpenRouter**: key with a monthly spend limit; `AI_MODE=openrouter`; run `pnpm kb:reindex` and `pnpm eval:assistant` and read the failures. (Dev)

## Domain and security

- [ ] Domain bought, DNS on Vercel, HTTPS active; set `APP_URL` to it and replace the `fabra.example` placeholder in `lib/env.ts` and the WhatsApp templates. (Dev)
- [ ] `RECEIPT_LINK_SECRET` set to a long random value and stored in the password manager (changing it breaks old receipt and pay links). (Dev)
- [ ] Response headers checked on the live domain (securityheaders.com should show A). (Dev)
- [ ] Admin accounts: only real staff numbers have `staff` / `admin`; remove the seed admin `+233200000001`. (Ops)
- [ ] Re-run `docs/security-review.md` and `pnpm audit`. (Dev)

## Monitoring

- [ ] **Sentry**: project created, `SENTRY_DSN` + `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_ENVIRONMENT=production`; trigger a test error and see it arrive; alert rule to email/Slack on new issues. (Dev)
- [ ] **PostHog** (EU cloud): `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST`; check `order_paid` and `shipping_estimate_created` arrive. (Dev)
- [ ] Uptime check on the home page and `/ship` with SMS/WhatsApp alert. (Ops)

## Prices, rates and content (business sign-off)

- [ ] Pricing config reviewed in `/admin/pricing`: service fee, FX margin, China delivery, Paystack fee pass-through, delivery fees by region (all seeds are placeholders). (Owner)
- [ ] Live FX source configured (`FX_PROVIDER=http`) and the rate in admin matches the bank/MoMo rate you buy at. (Owner)
- [ ] Every rate card in `/admin/shipping` checked against the forwarder's current price list; placeholder flags cleared; unused lanes deleted. (Owner)
- [ ] Partner forwarder's rate sheet connected (`FORWARDER_SHEET_URL`) and synced; DHL Express and SeaRates accounts set up and `LIVE_CARRIER_RATES=true` after checking a few live prices against real invoices (`docs/shipping-rate-sources.md`). (Owner)
- [ ] Duty rates in `/admin/shipping/duty` (loaded from GRA's published rates) checked with a licensed customs broker, especially the HS duty band per category, and marked confirmed. (Owner)
- [ ] Press "Check now" on `/admin/shipping/duty` once after deploy and confirm both GRA pages read without errors. (Dev)
- [ ] Prohibited items list checked against GRA customs rules and airline/forwarder rules. (Owner)
- [ ] Pickup points have real addresses, hours and phone numbers. (Ops)
- [ ] Knowledge base: every `[VERIFY]` in `content/kb` resolved, articles published in `/admin/assistant`. (Owner)
- [ ] Elim account (product data + buying) and OT Commerce key (fallback product data) set up as in `docs/buying-and-catalogue-partners.md`; field mappings checked against real responses with test keys; Elim webhook registered. Place 2 or 3 small real orders through Elim with `ELIM_AUTO_PAY=false` before turning auto-pay on. (Owner + Dev)
- [ ] Forwarder's China warehouse address in `CHINA_WAREHOUSE_*`. (Ops)

## Legal

- [ ] Terms of service, privacy policy (Ghana Data Protection Act 2012; register with the Data Protection Commission), refund policy and shipping policy reviewed by a lawyer and linked from the footer and checkout. (Owner)
- [ ] Business registration and tax details on receipts. (Owner)

## Launch day

- [ ] Place one real order end to end with a staff phone: quote, MoMo payment, WhatsApp updates, purchase, QC photos, shipment, delivery, receipt. (Ops)
- [ ] One real refund to MoMo and one to store credit. (Ops)
- [ ] Staff trained on `/admin` (order queue, shipments, refunds, leads, assistant hand-offs). (Ops)
