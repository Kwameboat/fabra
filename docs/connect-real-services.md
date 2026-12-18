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
| 2 | Apify (or Elim) | Real 1688 + Taobao products | Apify: $5 free each month, about 5 US cents per new search | 10 minutes |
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

## 2. Apify: real products (works with a Ghana card)

Elim top-ups can't be paid from Ghana, so FaBraH can use Apify instead. Apify runs two ready-made
scrapers, one for 1688 and one for Taobao/Tmall, and charges per product found.

1. On your phone, open Chrome and go to **https://console.apify.com/sign-up**. Tap
   **Sign up with Google** (or use email and confirm it).
2. Skip the questions if asked. You are on the **Free** plan: $5 of usage every month, no card.
3. Tap the menu > **Settings** > **API & Integrations**. Under **Personal API tokens**, copy the
   token (tap the copy icon).
4. Paste into Coolify (replace any `CATALOG_PROVIDER=elim` line):

```
CATALOG_PROVIDER=apify
APIFY_TOKEN=paste-the-token-here
```

5. Redeploy, then run `pnpm db:deploy` in Coolify > app > Terminal (adds the seller columns).

**What customers see:** every new search covers 1688 and Taobao, labelled on each product.
1688 products show the minimum order and bulk price breaks, and quotes enforce the minimum.
Tmall stores and certified 1688 suppliers with 3+ years on 1688 get a **Trusted seller** badge
and are listed first.

**Keeping the cost down (built in):**
- Only searches for new words are paid: about 12 products from each site, roughly $0.05 a search.
  Repeat and similar searches come free from the FaBraH catalogue.
- The home page "Trending" row only shows products already in the catalogue: it never pays.
- A product page is fetched once (all photos, and colour/size options on 1688) for under a cent,
  then kept for a week, so later visitors open it free.
- The $5 free credit covers roughly 100 new searches a month. When you need more, add a card under
  **Billing** (Visa/Mastercard from Ghana work) and set a monthly spending limit there.
- To search only one site, add `APIFY_PLATFORM=1688` or `APIFY_PLATFORM=taobao`. For fewer products
  per search, `APIFY_MAX_ITEMS=8`.

**Limits:**
- The first search for new words takes up to a minute; after that it is instant from the catalogue.
- 1688 product pages show every photo and the colour/size options with prices and stock.
- Taobao product pages show every photo, but Taobao hides its options from scrapers, so customers
  type the colour/size they want in a box on the product page; staff see it on the order.
- Pasted Taobao links work. Pasted 1688 links only open if search already found that product.
- Photo search is not available.

## 2b. Elim: real products (if you can pay Elim)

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
