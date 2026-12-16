# Buying partners and product-data APIs

Researched 16 Dec 2026. FaBra needs two kinds of outside service:

- **Product data**: turn a Taobao/Tmall/1688 link (or a photo, or keywords) into title, photos, options, prices and MOQ.
- **Buying partner**: actually place and pay the order with the Chinese seller and have it shipped to our forwarder's warehouse in China.

Very few buying agents publish a real ordering API. Most popular agents (Superbuy, CSSBuy, Sugargoo, Hoobuy and others) are consumer websites with no public API for businesses. The picks below are the ones with documented APIs that a Ghana business can sign up for.

## Picks

| Role | 1st choice | 2nd choice |
| --- | --- | --- |
| Buying partner | **Elim** (elim.asia) | **BuyEasy** (open.buyeasyapi.com) |
| Product data | **Elim Product API** | **OTAPI** by OT Commerce (otcommerce.com) |

### Elim: buying + product data (recommended primary for both)
- Order API for Taobao/Tmall and 1688: preview (price and stock check), create with an idempotency key, cancel, China tracking, and signed webhooks (`order.updated`, `payment.updated`). Docs: https://elim.asia/en/docs/order
- Product API v2: detail, keyword search, image search (photo upload), categories, Taobao shipping fee. Docs: https://elim.asia/en/docs/product
- Money: you top up an Elim wallet; Elim pays sellers in CNY. Fee per order 0.5% (min ¥2, max ¥1,000); product API has a free tier, paid plans by quota.
- Using Elim for both data and buying means the option (SKU) ids in a FaBra quote are exactly the ones Elim needs to buy.
- Caveats: newer company with few public details (appears Vietnam-based); no sandbox, so test with small real orders. Does not cover Pinduoduo or AliExpress.

### BuyEasy: second buying partner
- OPEN API for cross-border developers: 1688 and Taobao ordering (preview, create, cancel, confirm receipt), product and image search, Weidian. Docs (Chinese): https://gl4sfvvtac.apifox.cn/
- Auth: app_key + bearer token after applying as a developer.
- Caveats: Chinese-language docs and support; no status webhook, so staff track orders in the BuyEasy dashboard and update FaBra by hand. The Taobao create-order path is inferred from their naming and must be confirmed with BuyEasy before use.

### OTAPI (OT Commerce): second product-data source
- Running since the early 2010s; covers Taobao/Tmall, 1688 and more, translated to English. Methods used: `GetItemFullInfo`, `BatchSearchItemsFrame` (keywords and photos). Docs: https://docs.otapi.net
- Pricing (OT price list): keys from $150 to $600 up front plus $0.001 to $0.012 per call, minimum about $150 a month; photo search is a paid add-on. 5-day free test.
- Used as the fallback when Elim can't find or reach a product.

### Considered and not picked
- **Lovbuy API**: cheap product data (¥5 per 100 calls) but no ordering, and its own docs warn Taobao is "not very stable".
- **CJ Dropshipping API**: excellent API, but sells from its own catalogue rather than buying any Taobao/1688 link.
- **Official 1688 / Taobao open platforms**: buyer ordering APIs need a Chinese company and approval.
- **Scraper marketplaces (Apify, RapidAPI actors)**: fine for research, too fragile for quoting real prices.

## What to sign up for

1. **Elim**: create an agency account at https://in.elim.asia, top up the wallet, copy the API base URL and key, register the webhook `https://<your domain>/api/webhooks/elim` and copy its `whsec_` secret.
2. **OT Commerce**: request a test key at https://otcommerce.com (choose the Taobao and 1688 providers; add photo search if wanted).
3. **BuyEasy** (optional second buyer): apply as a developer at https://open.buyeasyapi.com to get an app_key and token; ask them to confirm the Taobao create-order endpoint.
4. **Forwarder warehouse**: the China address of the forwarder who consolidates and ships to Ghana (name, phone, province, city, district, street, postcode).

Then set in production:

```
CATALOG_PROVIDER=elim
CATALOG_FALLBACK=otapi
ELIM_API_URL=...   ELIM_API_KEY=...   ELIM_WEBHOOK_SECRET=whsec_...
OTAPI_INSTANCE_KEY=...
PARTNER_DEFAULT=manual        # switch to elim after a few test orders
ELIM_AUTO_PAY=false           # true once you trust the price check
CHINA_WAREHOUSE_NAME=... (and the other CHINA_WAREHOUSE_* values)
```

## How it works in FaBra

- Staff pick the buying partner on an order in `/admin` (Staff by hand, Elim, BuyEasy). FaBra splits the order into one marketplace order per platform, shipped to the China warehouse with the FaBra order number on the address.
- Before buying, Elim previews the price. FaBra only lets Elim pay automatically when `ELIM_AUTO_PAY=true` **and** the seller's price is at most 5% (configurable) above what the customer paid for. Otherwise the order waits for a person to approve the payment in Elim, and the order timeline says why.
- Elim webhooks add notes to the order timeline. When every marketplace order is paid, the order moves to "Bought" and the customer gets the WhatsApp update. Problems (cancelled, closed, payment rejected) are only noted, for staff to handle.
- Field mappings follow each provider's public docs. Check them against real responses with your test keys before switching on: the adapters validate everything and fail loudly rather than quote a wrong price.
