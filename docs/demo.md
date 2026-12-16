# Try FaBra (demo)

The demo runs the whole app in **mock mode** in GitHub Codespaces: sample products, test payments
(nothing is charged), and WhatsApp messages that appear on a page instead of being sent. It uses
your free GitHub Codespaces hours (personal accounts get 120 core hours a month; this demo uses a
4-core machine, so about 30 hours). Stop it when you're done.

## Start it (phone or computer)

1. Sign in to GitHub in your browser (Chrome on Android works).
2. Open **https://codespaces.new/Kwameboat/fabra?quickstart=1** and tap **Create codespace**.
3. Wait about 5 minutes the first time (about 2 minutes on later starts). When it's ready, the app
   opens in a new tab. If it doesn't, open the **Ports** tab, find **FaBra app (3000)** and tap the
   globe icon. Progress is in `/tmp/fabra-demo.log`.

## What to try

- **Sign in:** enter any Ghana number, e.g. `0241234567`. Open `/dev/inbox` in another tab to see the
  code that would go to WhatsApp, then type it in.
- **Shop:** paste any 1688, Taobao or Pinduoduo link, or browse the sample products, add to cart and
  check out. At the test payment page pick **Success**.
- **Shipping estimator:** `/ship`.
- **Assistant:** the chat button, or send a message to the shop from `/dev/inbox`.
- **Staff admin:** sign in with `0200000001` (the demo admin), then open `/admin`.

## Stop it

github.com/codespaces → the three dots next to the codespace → **Stop codespace** (or **Delete**).
Idle codespaces stop by themselves after 30 minutes.
