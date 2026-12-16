# Shipping estimator: where prices come from

Researched 16 Dec 2026. Goal: estimates close to what a shipment from China (or anywhere) to Ghana really costs, including Ghana-side charges.

## The short answer

No Ghanaian clearing agent or China–Ghana consolidator we found publishes a pricing API. The ones customers actually use (Guangzhou/Yiwu consolidators shipping to Accra and Kumasi) publish prices per kg and per CBM on WhatsApp, Instagram or their websites, and change them every few weeks. So FaBra combines three sources:

| Source | Covers | How it connects | Status |
| --- | --- | --- | --- |
| **Your partner forwarder's rate sheet** | Air per kg and sea per CBM, China → Ghana, door or warehouse pickup, including Ghana clearing if they quote it that way | They keep a Google Sheet in our rate-card format; FaBra pulls it every night (and on demand from `/admin/shipping`) | Built |
| **DHL Express (MyDHL API)** | Express courier, any country → Ghana, door to door, your account's real prices | Live call for each estimate | Built (needs account) |
| **SeaRates Logistics Explorer API** | Air freight, sea LCL and full containers (20ft / 40ft) from 100+ forwarders, port to port | Live call for each estimate | Built (needs account) |

Live prices win over rate cards for the same method when the carrier answers within the time limit (5 seconds by default); otherwise the rate card is used, so the page never hangs. SeaRates prices are port to port: FaBra adds the Ghana port/handling fees from the matching rate card. Every live price is marked "live rate" on the estimate.

## Customs duty

There is no public API for Ghana customs (GRA's ICUMS system has no developer access). Duty stays in the admin **Duty config** (per item category: ECOWAS CET import duty band, VAT 15%, NHIL 2.5% and GETFund 2.5% on CIF + duty, ECOWAS 0.5%, AU 0.2% and EXIM 0.75% levies and the 2% Special Import Levy on CIF), loaded from GRA's published rates, with a "verified" tick per row for the broker.

**Duty watcher:** every day at 04:00 the app reads GRA's [Customs tariffs and levies](https://gra.gov.gh/customs/customs-tariffs-and-levies/) and [VAT on imports](https://gra.gov.gh/domestic-tax/tax-types/vat-on-imports-and-exports/) pages. When a page changes and a levy rate differs from ours, the change waits in `/admin/shipping/duty` for staff to approve or reject. Staff can add more official pages there. The HS-code duty bands still come from a broker.

To keep those rates right:
- **DHL Duty & Tax Calculator API** (developer.dhl.com, Ghana supported, 30-day free trial, then paid per call) gives duties and taxes by HS code. Recommended for checking our categories; not wired in yet because DHL only gives the request format after you subscribe.
- A licensed Ghanaian customs broker should confirm the categories before launch (already on the go-live checklist).

## What to sign up for

1. **Partner forwarder (most important for accuracy):** agree with your China → Ghana forwarder that they keep their prices in a Google Sheet with our columns (download the format from `/admin/shipping` → "Download rate cards (CSV)"). In Google Sheets: File → Share → Publish to web → CSV, and put that link in `FORWARDER_SHEET_URL`, with their name in `FORWARDER_SHEET_NAME`.
2. **DHL Express:** open a DHL Express business account in Ghana (mydhl.express.dhl → open account), then request MyDHL API access at developer.dhl.com/express. You get an API key, secret and account number for `DHL_EXPRESS_*`.
3. **SeaRates:** create a business account at searates.com and ask for the Logistics Explorer API (air + sea). They give a platform ID and API key for `SEARATES_*`. Paid plans; ask for pricing for about 1,000 to 5,000 rate requests a month.
4. Set `LIVE_CARRIER_RATES=true`.

## Considered and not picked
- **Freightos** freight calculator API: good market ranges, but developer access is by invitation and it gives ranges rather than bookable prices.
- **FedEx / UPS rating APIs**: work like DHL; add later if customers prefer them. DHL has the widest network in Ghana.
- **Zonos / Avalara landed cost**: strong duty engines, priced for large online shops (sales demo, no self-service).

## Caveats
- Field names for DHL and SeaRates follow their public documentation; both adapters are tested against simulated responses only. Check them with your test credentials before switching on.
- SeaRates prices between coordinates of main cities/ports (Guangzhou, Shenzhen, Yiwu, Shanghai, Ningbo, Foshan, Hong Kong, Dubai, London, New York, Istanbul → Tema, Accra, Kumasi, Takoradi). Other origins use the country's main port.
