# Running FaBraH on Coolify

Plain steps for the Coolify dashboard. The app itself already builds and runs on Coolify (Nixpacks, no Dockerfile needed). What it needs on top is a database (self-hosted Supabase in the same Coolify project), a few settings, and HTTPS.

You never paste secrets into chat or into the code: they only go into Coolify's **Environment Variables** and the Supabase service's settings.

## 1. Supabase on your own server (Coolify service)

FaBraH uses a self-hosted Supabase inside the same Coolify project ("FaBraH Agent → production").

1. Open the Supabase service. In **Service configuration**, type `postgres` in **PostgreSQL · Database Name**, click **Save**, then **Deploy** (top right). The first start downloads about a dozen containers and takes 3 to 10 minutes. It needs about 4 GB of free memory on the server.
2. Wait until the status at the top says **Running (healthy)**. If it stays **Exited** or **Degraded**, scroll down to **Compose resources** and open the logs of the one that is red.
3. Collect these values (all inside the Supabase service, nothing to copy from supabase.com):
   - **Supabase address**: **Links** (top right) or **Domains**, the one for the API gateway (`supabase-kong` or `supabase-envoy`), e.g. `http://supabasekong-xxxx.161.97.178.171.sslip.io`. Switch it to `https://` there too and redeploy, so phones can use it.
   - **Environment Variables** of the service: `SERVICE_SUPABASEANON_KEY` (anon key), `SERVICE_SUPABASESERVICE_KEY` (service_role key, secret) and `SERVICE_PASSWORD_POSTGRES` (database password, secret).
   - **Database host name**: `supabase-db-` followed by the service id from the browser address bar, here `supabase-db-p8bqcek6mmo0mwxyhv1uxhyw`. The app reaches it over Coolify's internal network (keep "Connect to the predefined Coolify network" on).

## 2. Add the settings to the FaBraH app in Coolify

Coolify → your FaBraH **application** (not the Supabase service) → **Environment Variables** → add each one (use **Developer view** to paste many at once), then **Save**:

| Name | Value |
| --- | --- |
| `APP_URL` | the site address, e.g. `https://sbjvtr15w7zm4sgm2ygukywp.161.97.178.171.sslip.io` (later your own domain) |
| `DATABASE_URL` | `postgresql://postgres:<SERVICE_PASSWORD_POSTGRES>@supabase-db-p8bqcek6mmo0mwxyhv1uxhyw:5432/postgres` |
| `NEXT_PUBLIC_SUPABASE_URL` | the Supabase address from step 1.3 (https) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the value of `SERVICE_SUPABASEANON_KEY` |
| `SUPABASE_SERVICE_ROLE_KEY` | the value of `SERVICE_SUPABASESERVICE_KEY` |
| `STORAGE_MODE` | `supabase` |
| `RECEIPT_LINK_SECRET` | any long random text (40+ characters). Save it in your password manager: changing it later breaks old receipt links |
| `SEND_SMS_HOOK_SECRET` | from step 5 below (add it when you get there) |

Everything else (Paystack, WhatsApp, product data, AI, FX) stays on its built-in practice ("mock") mode until you have those accounts. The full list with explanations is in `.env.example`.

## 3. Turn on HTTPS

Coolify → application → **Configuration → General → Domains**: change `http://…` to `https://…` (same address), **Save**, then **Redeploy**. Coolify gets a free Let's Encrypt certificate by itself. Later, when you buy a domain (e.g. `fabrah.com.gh`), point its DNS `A` record to your server IP `161.97.178.171`, put `https://fabrah.com.gh` in the same Domains box, and update `APP_URL`.

## 4. Set up the database tables and starting data (once)

After the redeploy finishes: Coolify → application → **Terminal** → pick the running container → **Connect**, then type:

```
pnpm db:deploy && pnpm db:seed
```

It prints each step and ends with "Seeded …". It's safe to run again: it skips what's already there and never overwrites prices you changed in Admin. Run `pnpm db:deploy` again after future updates that add database changes.

## 5. Phone login (Supabase service)

Self-hosted Supabase has no Auth Hooks page, so this is set in its compose file.

1. Make up the hook secret: run `echo "v1,whsec_$(openssl rand -base64 32)"` in the FaBraH app's **Terminal** and copy the result. Put it in the FaBraH app as `SEND_SMS_HOOK_SECRET`.
2. Supabase service → **Edit Compose File** → find the `supabase-auth:` service → under its `environment:` add these lines (same indentation as the others), then **Save** and **Deploy**:
   ```
   - GOTRUE_HOOK_SEND_SMS_ENABLED=true
   - GOTRUE_HOOK_SEND_SMS_URI=https://<your FaBraH address>/api/auth/send-sms-hook
   - GOTRUE_HOOK_SEND_SMS_SECRETS=<the same v1,whsec_... value>
   ```
   The address must be https: Supabase refuses plain http for hooks.
3. Supabase service → **Environment Variables**: set `GOTRUE_SITE_URL` (or `SITE_URL`) to your FaBraH address, and check `ENABLE_PHONE_SIGNUP=true`. Save and Deploy.

Login codes go out by WhatsApp. Until the WhatsApp Business account is live (`WHATSAPP_MODE=live`), codes go to a practice inbox. **For testing only** you can add `DEV_TOOLS=true` in Coolify to read them at `/dev/inbox` (admin test phone `0200000001`). Anyone who knows that page can read every code, so remove `DEV_TOOLS` before real customers use the site.

### Sign in to Admin (your own number)

1. On the site open `/login`, type your WhatsApp number and tap **Send code**. This creates your account.
2. Coolify → FaBraH app → **Terminal**, run (with your number):
   ```
   pnpm admin:access 0241234567
   ```
   It makes that number an admin and, while WhatsApp is in practice mode, prints the login code that was just made for it. Codes last a few minutes, so do this right after tapping Send code.
3. Type the code on the site, then open `/admin`.

**After that, use an authenticator app instead (no WhatsApp or Terminal needed):** in Admin open **Sign-in security**, tap **Set up authenticator app**, scan the QR code with Google Authenticator (or Microsoft Authenticator, Authy) and type the code it shows. From then on: on `/login` type your number, tap **Send code**, and type the code from the authenticator app. Run `pnpm db:deploy` once after this update so its table exists. Lost the phone? `pnpm admin:access <number> --reset-authenticator` removes it.

Add staff the same way with `pnpm admin:access <number> staff`; take access away with `pnpm admin:access <number> customer`. Only people with Coolify access can do this, and no code is shown on the website, so it is safe to use on the live site (unlike `DEV_TOOLS`).

## 6. Check it

First open `/api/health` on your phone. It lists every setup step as OK or PROBLEM, with the fix for each problem, and never shows secret values.

Then open these on your phone: `/`, `/ship`, `/search?q=shoes`, `/ask`, `/login`. All should load with no error. If one shows "Application error", Coolify → application → **Logs** shows the reason.

## Later (before real customers)

- Background jobs (quote expiry, daily FX refresh, duty watcher, assistant replies on WhatsApp) need Inngest: create an Inngest app, add `JOBS_MODE=inngest`, `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY`, and sync `https://<domain>/api/inngest`.
- Health check (optional): Coolify → **Health Checks** → path `/`, port 3000.
- The rest of `docs/go-live-checklist.md` (Paystack live, WhatsApp templates, real prices, remove the seed admin `+233200000001`).
