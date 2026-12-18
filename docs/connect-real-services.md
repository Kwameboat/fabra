# Connect real services (step by step, on an Android phone)

Every service in FaBraH starts on demo data. This guide switches them to the real thing, most
important first. Each step ends with lines to paste into Coolify.

**How to paste in Coolify:** open Coolify > your FaBraH app > **Environment Variables** >
**Developer view**. Add the lines at the bottom (one `NAME=value` per line, no spaces around `=`),
press **Save**, then press **Redeploy**. When it shows Running, open
`https://<your app>/api/health?live=1`. Each service shows `OK` or `PROBLEM` with what to fix.

| # | Service | What it gives you | Cost | Time |
| --- | --- | --- | --- | --- |
| 1 | Exchange rates | Real cedi prices | Free, no account | 1 minute |
| 2 | Elim | Real 1688 / Taobao products, later buying | 100 free requests, then $10/month for 2,000 | 15 minutes |
| 3 | OpenRouter | The real AI assistant | Pay as you go, start with $5 | 10 minutes |
| 4 | Paystack (test mode) | Real checkout screens, no real money | Free | 15 minutes |
| 5 | Paystack (live) | Real MoMo and card payments | Fee per payment | Days (business checks) |
| 6 | WhatsApp Cloud API + Inngest | Codes and updates on WhatsApp, assistant on WhatsApp | Free tier, Meta fees per message | Days (Meta checks) |

## 1. Exchange rates (no sign-up)

Paste:

```
FX_PROVIDER=http
FX_API_URL=https://open.er-api.com/v6/latest/USD
```

The rate updates once a day. FaBraH adds its FX margin on top (`fx_margin_bps` in `/admin/pricing`, 3% to start).

## 2. Elim: real products

1. On your phone, open Chrome and go to **https://in.elim.asia**.
2. Tap **Register** (Đăng ký). Use your business email and a strong password. Open the email Elim
   sends and tap the link to activate the account. If the site shows Vietnamese, use the language
   menu at the top, or Chrome's menu (three dots) > **Translate**.
3. Log in. In the dashboard, open **API Keys**.
4. Type a name such as `FaBraH server` and tap **Generate**.
5. Copy the key straight away (it is shown only once). Paste it in a note for a moment.
6. Paste into Coolify:

```
CATALOG_PROVIDER=elim
ELIM_API_URL=https://openapi.elim.asia
ELIM_API_KEY=paste-the-key-here
```

**Plan:** a new account gets **100 free requests, once**. Each new search (not already in the FaBraH catalogue), each product page opened
for the first time in 24 hours, and the home page's trending row (10 searches a day) uses requests.
That is enough to test for a day or two. For customers, buy the **Individual** plan ($10/month,
2,000 requests) or a larger one under **Pricing** in the dashboard. Elim takes bank transfer or
WorldFirst; if paying from Ghana is hard, ask Elim support (chat in the dashboard) for another way.

**FaBraH catalogue (saves money):** every product Elim returns is saved in FaBraH's own database.
A later search is answered from there, free, when 6 or more saved products match all its words
("wigs" also finds "human hair wig"), or when the same words were searched in the last 30 days.
Products opened from a pasted link are saved too. Staff can see and hide saved products at
`/admin/catalogue`. After a deploy that adds database tables, run `pnpm db:deploy` in Coolify >
app > Terminal (the `/api/health` page says when).

**Known limits:** photo search needs a paid plan. Pasted 1688 links work. Pasted Taobao links with a
plain number id may show "not found" (Elim wants its own Taobao id); searching works.

Buying through Elim (`PARTNER_DEFAULT=elim`) comes later, after a few test orders: see
`docs/buying-and-catalogue-partners.md`.

## 3. OpenRouter: the AI assistant

1. Open **https://openrouter.ai** and tap **Sign in** > **Continue with Google**.
2. Menu > **Credits** > **Add credits**. Pay $5 or $10 by card.
3. Menu > **Keys** > **Create key**. Name it `FaBraH`, set **Credit limit** to e.g. `10`, tap
   **Create**, and copy the key (starts with `sk-or-`).
4. Paste:

```
AI_MODE=openrouter
OPENROUTER_API_KEY=sk-or-paste-the-key-here
```

5. After the redeploy, open Coolify > app > **Terminal** > **Connect** and type `pnpm kb:reindex`
   so the help articles are searchable by the real AI.

The app also stops the assistant for the day after $10 of AI use (`AI_DAILY_SPEND_CAP_USD`).

## 4. Paystack in test mode

1. Open **https://paystack.com**, tap **Create a free account**, choose **Ghana**, and fill in your
   name, business name, email and phone. Confirm your email.
2. In the dashboard make sure the top switch says **Test mode**.
3. Menu > **Settings** > **API Keys & Webhooks**. Copy the **Test Secret Key** (`sk_test_...`) and
   the **Test Public Key** (`pk_test_...`).
4. On the same page, in **Test Webhook URL**, enter
   `https://<your app>/api/webhooks/paystack` and tap **Save changes**.
5. Paste:

```
PAYSTACK_MODE=live
PAYSTACK_SECRET_KEY=sk_test_paste-here
PAYSTACK_PUBLIC_KEY=pk_test_paste-here
```

Checkout now opens the real Paystack page with test MoMo numbers and test cards; no real money moves.

## 5. Paystack live

In the Paystack dashboard tap **Activate business** and send the documents it asks for (business
registration, ID, bank or MoMo account for payouts). Once approved, copy the **Live** keys
(`sk_live_...`, `pk_live_...`) into the same two variables, and set the **Live Webhook URL** to the
same address.

## 6. WhatsApp and background jobs

These take Meta business checks and template approval, so start them when products and payments
work. Steps are in `docs/go-live-checklist.md` (Meta / WhatsApp and Inngest lines).
