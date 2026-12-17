# Running FaBraH on Coolify

Plain steps for the Coolify dashboard. The app itself already builds and runs on Coolify (Nixpacks, no Dockerfile needed). What it needs on top is a database (Supabase), a few settings, and HTTPS.

You never paste secrets into chat or into the code: they only go into Coolify's **Environment Variables** and Supabase's dashboard.

## 1. Create the Supabase project (database + phone login)

1. Go to supabase.com, sign in, **New project**. Name it `fabrah`, pick a strong database password (save it in your password manager) and a region close to Ghana (for example West EU / London or Frankfurt).
2. When it's ready, open **Project Settings → API keys** (or **Connect**) and keep the tab open. You need:
   - the **Project URL** (`https://xxxx.supabase.co`)
   - the **anon / publishable** key
   - the **service_role / secret** key (secret: only ever paste it into Coolify)
3. Click **Connect** (top of the project) → **Session pooler** and copy the connection string. Replace `[YOUR-PASSWORD]` in it with the database password from step 1. This is the `DATABASE_URL`. (Use the Session pooler, not "Direct connection": the direct one needs IPv6, which many servers don't have.)

## 2. Add the settings in Coolify

Coolify → your FaBraH application → **Environment Variables** → add each one (use **Developer view** to paste many at once), then **Save**:

| Name | Value |
| --- | --- |
| `APP_URL` | the site address, e.g. `https://sbjvtr15w7zm4sgm2ygukywp.161.97.178.171.sslip.io` (later your own domain) |
| `DATABASE_URL` | the Session pooler string from step 1.3 |
| `NEXT_PUBLIC_SUPABASE_URL` | the Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the anon / publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | the service_role / secret key |
| `STORAGE_MODE` | `supabase` |
| `RECEIPT_LINK_SECRET` | any long random text (40+ characters). Save it in your password manager: changing it later breaks old receipt links |
| `SEND_SMS_HOOK_SECRET` | from step 4 below (add it when you get there) |

Everything else (Paystack, WhatsApp, product data, AI, FX) stays on its built-in practice ("mock") mode until you have those accounts. The full list with explanations is in `.env.example`.

## 3. Turn on HTTPS

Coolify → application → **Configuration → General → Domains**: change `http://…` to `https://…` (same address), **Save**, then **Redeploy**. Coolify gets a free Let's Encrypt certificate by itself. Later, when you buy a domain (e.g. `fabrah.com.gh`), point its DNS `A` record to your server IP `161.97.178.171`, put `https://fabrah.com.gh` in the same Domains box, and update `APP_URL`.

## 4. Set up the database tables and starting data (once)

After the redeploy finishes: Coolify → application → **Terminal** → pick the running container → **Connect**, then type:

```
pnpm db:deploy && pnpm db:seed
```

It prints each step and ends with "Seeded …". It's safe to run again: it skips what's already there and never overwrites prices you changed in Admin. Run `pnpm db:deploy` again after future updates that add database changes.

## 5. Phone login (Supabase)

Supabase dashboard:

1. **Authentication → Sign In / Providers → Phone**: enable it.
2. **Authentication → URL Configuration**: Site URL = your `APP_URL`.
3. **Authentication → Auth Hooks → Add hook → Send SMS hook → HTTPS**: URL `https://<your address>/api/auth/send-sms-hook`. Click **Generate secret**, copy it (it starts with `v1,whsec_`) into Coolify as `SEND_SMS_HOOK_SECRET`, Save, Redeploy.

Login codes go out by WhatsApp. Until the WhatsApp Business account is live (`WHATSAPP_MODE=live`), codes go to a practice inbox. **For testing only** you can add `DEV_TOOLS=true` in Coolify to read them at `/dev/inbox` (admin test phone `0200000001`). Anyone who knows that page can read every code, so remove `DEV_TOOLS` before real customers use the site.

## 6. Check it

Open these on your phone: `/`, `/ship`, `/search?q=shoes`, `/ask`, `/login`. All should load with no error. If one shows "Application error", Coolify → application → **Logs** shows the reason.

## Later (before real customers)

- Background jobs (quote expiry, daily FX refresh, duty watcher, assistant replies on WhatsApp) need Inngest: create an Inngest app, add `JOBS_MODE=inngest`, `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY`, and sync `https://<domain>/api/inngest`.
- Health check (optional): Coolify → **Health Checks** → path `/`, port 3000.
- The rest of `docs/go-live-checklist.md` (Paystack live, WhatsApp templates, real prices, remove the seed admin `+233200000001`).
