# WhatsApp through Evolution API (your own server)

Evolution API runs in your Coolify and links **one ordinary WhatsApp number** to FaBraH by scanning a QR
code, like WhatsApp Web. FaBraH then sends login codes and order updates from that number. No Meta
approval, no templates and no Meta fee per message.

## The honest trade-off

- **Evolution with a QR code ("Baileys") is not an official WhatsApp API.** WhatsApp's terms only allow
  automated business messages through Meta's Cloud API. No setting can make the QR link fully allowed, so
  WhatsApp **can still ban the number**. The safeguards below make that much less likely, not impossible.
- **The only fully rule-following way is Meta's Cloud API** (`WHATSAPP_PROVIDER=meta`, steps in
  `docs/whatsapp-login.md`). It needs Meta's business checks and costs a small fee per code, but the number
  can't be banned for using it.
- Sensible plan: start on Evolution to launch quickly and cheaply, and move to Meta once orders grow. Moving is
  only a change of settings in Coolify.

## Safeguards built into FaBraH (Evolution only)

- Codes only go to someone who just typed their number on the login page and ticked the agreement; nothing
  is sent to people who didn't ask. Order updates only go to customers with "WhatsApp updates" on.
- The login page limits codes to 5 per number and 20 per internet connection per hour.
- Whole-number limits: at most `EVOLUTION_MAX_PER_MINUTE` (10) messages a minute and `EVOLUTION_MAX_PER_DAY`
  (300) a day, and `EVOLUTION_MAX_PER_NUMBER_PER_DAY` (8) to one customer a day. Over a limit, a login code
  says "please wait a minute"; order updates wait and retry.
- Each message waits a random 1 to 5 seconds and shows "typing…" first, instead of leaving at machine speed.
- The code message is short plain text with no link: "_123456_ is your FaBraH verification code. It
  expires in 10 minutes. For your security, do not share this code."
- No bulk or marketing messages: FaBraH never sends promotions over WhatsApp.

Your part (these matter as much as the code):

1. Use a **dedicated SIM** for FaBraH, not your personal number. Use the **WhatsApp Business app** on it,
   with the FaBraH name, logo, address and a description.
2. Use the number normally for a week or two before linking it: chat with friends and customers, so it
   isn't a brand-new number that suddenly sends hundreds of messages.
3. Ask customers to save the number and to message it first. A
   number that people reply to and save is far less likely to be flagged.
4. Keep the phone charged and online. If WhatsApp shows a warning, stop and switch to Meta.
5. Raise the limits slowly (for example 300 a day the first month), never all at once.

## Set up in Coolify

1. Coolify > your project > **+ New** > **Service** > search **Evolution API** > add it on the same server.
   In the service's **Environment Variables**, copy the value of `SERVICE_PASSWORD_AUTHENTICATIONAPIKEY`
   (this is the API key). Give it a domain (for example `https://evo.<your address>`) and **Deploy**.
2. Open `https://<evolution address>/manager` on a computer, log in with the server address and that API key.
3. **Instance** > **+**: name `fabrah`, channel **Baileys**, number = the FaBraH WhatsApp number (with 233).
   Save, open it and choose **Get QR code**.
4. On the FaBraH phone: WhatsApp Business > **Linked devices** > **Link a device** > scan the QR code.
   The instance should say **open** / connected.
5. In the instance **Settings**, turn **on** "Reject calls" (with a short message such as "Please send a
   text message") and **off** "Always online" and "Read messages".
6. FaBraH app in Coolify > **Environment Variables**:

   | Variable                           | Value                                                    |
   | ---------------------------------- | -------------------------------------------------------- |
   | `WHATSAPP_MODE`                    | `live`                                                   |
   | `WHATSAPP_PROVIDER`                | `evolution`                                              |
   | `EVOLUTION_API_URL`                | the Evolution address, e.g. `https://evo.<your address>` |
   | `EVOLUTION_API_KEY`                | the `SERVICE_PASSWORD_AUTHENTICATIONAPIKEY` value        |
   | `EVOLUTION_INSTANCE`               | `fabrah`                                                 |
   | `EVOLUTION_MAX_PER_MINUTE`         | `10` (optional, this is the default)                     |
   | `EVOLUTION_MAX_PER_DAY`            | `300` (optional)                                         |
   | `EVOLUTION_MAX_PER_NUMBER_PER_DAY` | `8` (optional)                                           |

   `SEND_SMS_HOOK_SECRET` and the Supabase hook lines from `docs/deploy-coolify.md` step 5 must already be
   there. Save, **Redeploy**, and remove `DEV_TOOLS` once real codes arrive.

7. Open `/api/health?live=1`: "WhatsApp" must say the instance `fabrah` is **open**. Then sign in on `/login`
   with your own WhatsApp number.

## What doesn't work on Evolution yet

Customers' messages **to** the FaBraH number (the WhatsApp assistant) still come only through Meta's webhook.
On Evolution, answer them yourself in the WhatsApp Business app for now.

## If something goes wrong

- "This number doesn't seem to use WhatsApp": the customer typed a number with no WhatsApp.
- "Too many codes are going out right now": a safety limit is full. Wait, or raise the limits slowly.
- `/api/health?live=1` says `close` or `connecting`: the phone was unlinked or offline. Scan the QR code again
  (step 3 and 4).
- 401/403: `EVOLUTION_API_KEY` doesn't match the server's key. 404: wrong `EVOLUTION_INSTANCE`.
