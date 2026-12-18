# Login codes on WhatsApp

FaBraH asks for the customer's **WhatsApp number** when they sign in or create an account, and sends the
6-digit code there as a WhatsApp message (no SMS). Supabase makes and checks the code; it hands each code
to `/api/auth/send-sms-hook`, which sends it with Meta's WhatsApp Cloud API using an approved
**Authentication** template with a **Copy code** button.

This page is the official route (Meta Cloud API, `WHATSAPP_PROVIDER=meta`). The cheaper self-hosted
route through Evolution API, and why it carries a ban risk, is in `docs/whatsapp-evolution.md`.

Until the steps below are done (`WHATSAPP_MODE=mock`), no message leaves the server: codes land in the
practice inbox `/dev/inbox` (only visible with `DEV_TOOLS=true`, for testing).

## 1. Meta: business, app and number (once)

1. **business.facebook.com**: create (or open) the FaBraH business portfolio. Settings > Business info:
   start **Business verification** (business registration documents). Authentication templates and
   messaging more than a test list of numbers need it; it can take a few days.
2. **developers.facebook.com** > My Apps > **Create app** > use case "Connect with customers through
   WhatsApp" (type Business), linked to that portfolio.
3. App > WhatsApp > **API Setup**: add a phone number for FaBraH. Use a number that is **not** already on
   the WhatsApp or WhatsApp Business app (or delete that account first). Verify it by SMS or call, and set
   the display name "FaBraH" (Meta reviews the name).
   Copy the **Phone number ID** (a long number shown under the phone number; not the phone number itself).
   Until your own number is live you can test with Meta's free test number: it only sends to up to 5
   numbers you add under "To".
4. **Permanent token**: business.facebook.com > Settings > Users > **System users** > Add (Admin) >
   Assign assets: your app (full control) and your WhatsApp account (full control) > **Generate token**
   for your app, expiry **Never**, permissions `whatsapp_business_messaging` and
   `whatsapp_business_management`. Copy it now (it is shown once). The temporary token on the API Setup
   page dies after 24 hours, so don't use that one in Coolify.
5. **App secret**: developers.facebook.com > your app > App settings > Basic > App secret > Show.
6. Add a payment method: WhatsApp Manager > Settings > Payment methods. Meta charges each code sent
   (authentication rate for Ghana; see Meta's pricing page). The first test sends are fine without it on
   the test number.

## 2. The login code template

WhatsApp Manager (business.facebook.com > WhatsApp accounts > WhatsApp Manager) > **Message templates**

> **Create template**:

- Category: **Authentication**
- Name: `otp_code` (exactly; or another name and put it in `WHATSAPP_OTP_TEMPLATE`)
- Language: **English** (code `en`). If you choose English (US), set `WHATSAPP_OTP_LANGUAGE=en_US`.
- Code delivery: **Copy code**
- Add security recommendation: **on**
- Code expires in: **10 minutes**

Submit. Authentication templates use Meta's fixed text, so approval is usually quick. The customer sees:
"123456 is your verification code. For your security, do not share this code." with a **Copy code** button.

## 3. Coolify: FaBraH app > Environment Variables

| Variable                   | Value                                                              |
| -------------------------- | ------------------------------------------------------------------ |
| `WHATSAPP_MODE`            | `live`                                                             |
| `WHATSAPP_PHONE_NUMBER_ID` | Phone number ID from step 1.3                                      |
| `WHATSAPP_ACCESS_TOKEN`    | permanent System User token from step 1.4                          |
| `WHATSAPP_APP_SECRET`      | App secret from step 1.5                                           |
| `WHATSAPP_VERIFY_TOKEN`    | any long random text (also typed into Meta's webhook page, step 4) |
| `WHATSAPP_OTP_TEMPLATE`    | `otp_code` (only if you used another name)                         |
| `WHATSAPP_OTP_LANGUAGE`    | `en` (or `en_US`, matching the template)                           |
| `OTP_CHANNEL`              | `whatsapp` (the default; you can leave it out)                     |

`SEND_SMS_HOOK_SECRET` and the three `GOTRUE_HOOK_SEND_SMS_*` lines in the Supabase compose file must already
be there (docs/deploy-coolify.md step 5); without them no code is sent at all. Despite the "SMS" in their
names, that hook is what sends the code by WhatsApp.

Save, then **Redeploy**. Remove `DEV_TOOLS` once real codes arrive.

## 4. Meta webhook (delivery reports and the WhatsApp assistant)

developers.facebook.com > your app > WhatsApp > **Configuration** > Webhook > Edit:
Callback URL `https://<your FaBraH address>/api/webhooks/whatsapp`, Verify token = `WHATSAPP_VERIFY_TOKEN`.
Then under Webhook fields subscribe to **messages**.

## 5. Check it

1. Open `/api/health?live=1` on your phone. "Login codes hook" and "WhatsApp" must say OK; WhatsApp shows the
   number and name Meta will send from.
2. Sign in on `/login` with your own WhatsApp number. The code arrives in WhatsApp from FaBraH within seconds.

If it fails:

- "This number doesn't seem to use WhatsApp": the number has no WhatsApp, or (Meta test number) it is not
  in the 5 allowed "To" numbers.
- "We could not send your code on WhatsApp": Coolify > FaBraH app > **Logs**, search "OTP". Common causes:
  `132001` template name/language doesn't match an approved template (check `WHATSAPP_OTP_TEMPLATE` /
  `WHATSAPP_OTP_LANGUAGE`), `190` token expired (make a System User token), `131042` payment method missing.
- No message and no error: the Supabase hook lines are missing; `/api/health` shows it.
