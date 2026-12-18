# Give FaBraH a short web address (about 10 minutes, ~$10 a year)

Right now the app lives at `https://fabrah.161.97.178.171.sslip.io`, which is hard to type and share.
A short name such as `fabrah.com` or `fabrah.shop` fixes that. You only buy it once a year.

## 1. Buy the name (on your phone)
1. Open **namecheap.com** or **porkbun.com** (both take Visa/Mastercard and many Ghana cards).
   For a `.com.gh` name use a Ghana registrar such as **dot.gh** or **ipage.com.gh**.
2. Search for `fabrah`. Pick `.com` if it is free; `.shop`, `.africa` or `.store` are fine too.
3. Pay for 1 year. Turn on the free "WHOIS privacy" if offered.

## 2. Point it at the server
In the registrar, open the name > **Advanced DNS** (or **DNS records**) and add:

| Type | Host | Value |
|------|------|-------|
| A    | @    | 161.97.178.171 |
| A    | www  | 161.97.178.171 |

Delete any "parking" record the registrar added. It can take 5 to 30 minutes to start working.

## 3. Tell Coolify
1. Coolify > your FaBraH app > **Configuration** > **Domains**: replace the sslip address with
   `https://fabrah.com,https://www.fabrah.com` (use your real name). Save.
2. **Environment Variables**: set `APP_URL=https://fabrah.com`. Save.
3. Press **Redeploy**. Coolify gets the free HTTPS padlock certificate by itself.

## 4. Share it
Send people `https://fabrah.com/install`: it shows an **Install** button (Android) or the
Add to Home Screen steps (iPhone), plus a "Share on WhatsApp" button.
