# WhatsApp message templates

Submit these in Meta Business Manager → WhatsApp Manager → Message templates. Language: English (`en`).
All order updates are **Utility** templates. The text below is generated from the registry in
`lib/whatsapp/templates.ts` (a unit test checks the two match), so change both together. Names must be
submitted exactly as written. Meta needs a sample value for each `{{n}}` when you submit.

How sending works: every order status change publishes `order/status.changed` after the database
transaction commits; the job queues a row in `notifications` (with its cost category) and delivers it
with retries. Customers who turned WhatsApp updates off in their profile get nothing. Delivery status
(sent, delivered, read, failed) comes back on `/api/webhooks/whatsapp`.

| Order status | Template |
| --- | --- |
| PAID | `payment_confirmed` (includes the signed PDF receipt link) |
| PURCHASED | `order_purchased` |
| AT_CHINA_WAREHOUSE | `order_received` |
| QC_DONE | `qc_ready` (link to the QC photos on the order page) |
| SHIPPED | `shipped` |
| ARRIVED_GHANA | `arrived_ghana` |
| READY_FOR_PICKUP | `ready_for_pickup` |
| OUT_FOR_DELIVERY | `out_for_delivery` |
| DELIVERED | `delivered` |
| Balance raised (weighing or staff) | `balance_due` |
| Refund paid (M7) | `refund_issued` |
| Quote expires in 2 hours, unpaid | `quote_expiring` |
| Staff send a firm shipping quote to a lead (M7.5) | `shipping_quote` (sent to the number the person gave on the form) |

## `otp_code` (category: Authentication)

Authentication templates use Meta's fixed text. Choose:

- Code delivery: **Copy code** button
- Security recommendation: **on** ("For your security, do not share this code.")
- Code expiry: **10 minutes**

Resulting message: `<code> is your verification code. For your security, do not share this code.`
Button: "Copy code".

Parameters sent by the app (`lib/auth/otp/senders.ts`): body `{{1}}` = code, button 0 (url) = code.

## `payment_confirmed` (category: Utility)

Body:

```text
Hi! We've received your payment of {{1}} for FaBraH order {{2}}. We'll buy your items from the seller and keep you posted here. Your receipt: {{3}}
```

Parameters: `{{1}}` = amount, `{{2}}` = order, `{{3}}` = receiptUrl

Button: **Visit website** (dynamic URL) "View order", URL `https://fabra.example/{{1}}` (the app sends the path, e.g. `orders/<id>`).

## `order_purchased` (category: Utility)

Body:

```text
Good news: we've bought the items for order {{1}}. The seller will send them to our China warehouse next.
```

Parameters: `{{1}}` = order

Button: **Visit website** (dynamic URL) "View order", URL `https://fabra.example/{{1}}` (the app sends the path, e.g. `orders/<id>`).

## `order_received` (category: Utility)

Body:

```text
Your items for order {{1}} have arrived at our China warehouse. We'll check them and send you photos.
```

Parameters: `{{1}}` = order

Button: **Visit website** (dynamic URL) "View order", URL `https://fabra.example/{{1}}` (the app sends the path, e.g. `orders/<id>`).

## `qc_ready` (category: Utility)

Body:

```text
We've checked your items for order {{1}}. See the photos here: {{2}}
```

Parameters: `{{1}}` = order, `{{2}}` = photosUrl

Button: **Visit website** (dynamic URL) "See photos", URL `https://fabra.example/{{1}}` (the app sends the path, e.g. `orders/<id>`).

## `shipped` (category: Utility)

Body:

```text
Order {{1}} is on its way to Ghana by {{2}}. Expected in Ghana in about {{3}} days.
```

Parameters: `{{1}}` = order, `{{2}}` = method, `{{3}}` = days

Button: **Visit website** (dynamic URL) "Track order", URL `https://fabra.example/{{1}}` (the app sends the path, e.g. `orders/<id>`).

## `arrived_ghana` (category: Utility)

Body:

```text
Order {{1}} has arrived in Ghana and is going through customs.
```

Parameters: `{{1}}` = order

Button: **Visit website** (dynamic URL) "Track order", URL `https://fabra.example/{{1}}` (the app sends the path, e.g. `orders/<id>`).

## `ready_for_pickup` (category: Utility)

Body:

```text
Order {{1}} is ready for pickup at {{2}}. Bring this message and your phone.
```

Parameters: `{{1}}` = order, `{{2}}` = place

Button: **Visit website** (dynamic URL) "View order", URL `https://fabra.example/{{1}}` (the app sends the path, e.g. `orders/<id>`).

## `out_for_delivery` (category: Utility)

Body:

```text
Order {{1}} is out for delivery today. The rider will call {{2}}.
```

Parameters: `{{1}}` = order, `{{2}}` = phone

Button: **Visit website** (dynamic URL) "View order", URL `https://fabra.example/{{1}}` (the app sends the path, e.g. `orders/<id>`).

## `delivered` (category: Utility)

Body:

```text
Order {{1}} has been delivered. Thank you for using FaBraH! Reply here if anything is wrong.
```

Parameters: `{{1}}` = order

Button: **Visit website** (dynamic URL) "View order", URL `https://fabra.example/{{1}}` (the app sends the path, e.g. `orders/<id>`).

## `balance_due` (category: Utility)

Body:

```text
Order {{1}} needs a balance of {{2}} ({{3}}). Please pay it so we can hand over your items.
```

Parameters: `{{1}}` = order, `{{2}}` = amount, `{{3}}` = reason

Button: **Visit website** (dynamic URL) "Pay balance", URL `https://fabra.example/{{1}}` (the app sends the path, e.g. `orders/<id>`).

## `refund_issued` (category: Utility)

Body:

```text
We've refunded {{1}} for order {{2}}. It can take a few days to reach your account.
```

Parameters: `{{1}}` = amount, `{{2}}` = order

Button: **Visit website** (dynamic URL) "View order", URL `https://fabra.example/{{1}}` (the app sends the path, e.g. `orders/<id>`).

## `shipping_quote` (category: Utility)

Body:

```text
Hi {{1}}, here is your FaBraH shipping quote for {{2}}: {{3}}. To book, pay {{4}} with MoMo or card using the button below.
```

Parameters: `{{1}}` = name, `{{2}}` = route, `{{3}}` = quote, `{{4}}` = amount

Button: **Visit website** (dynamic URL) "Pay and book", URL `https://fabra.example/{{1}}` (the app sends the path, e.g. `pay/<reference>?sig=…`).

## `quote_expiring` (category: Utility)

Body:

```text
Your FaBraH quote of {{1}} expires in about 2 hours. Pay now to lock the price.
```

Parameters: `{{1}}` = amount

Button: **Visit website** (dynamic URL) "Pay now", URL `https://fabra.example/{{1}}` (the app sends the path, e.g. `orders/<id>`).
