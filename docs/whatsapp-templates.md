# WhatsApp message templates

Submit these in Meta Business Manager → WhatsApp Manager → Message templates. Language: English (`en`).
The full set of order templates is added in milestone M5; this file lists what exists so far.

## `otp_code` (category: Authentication)

Authentication templates use Meta's fixed text. Choose:

- Code delivery: **Copy code** button
- Security recommendation: **on** ("For your security, do not share this code.")
- Code expiry: **10 minutes**

Resulting message: `<code> is your verification code. For your security, do not share this code.`
Button: "Copy code".

Parameters sent by the app (`lib/auth/otp/senders.ts`): body `{{1}}` = code, button 0 (url) = code.
