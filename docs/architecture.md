# Architecture

```mermaid
flowchart LR
  subgraph Client["Customer phone (PWA)"]
    UI["Next.js pages<br/>(RSC + small client islands)"]
    SW["Service worker (Serwist)<br/>offline shell"]
  end

  subgraph Vercel["Next.js on Vercel"]
    Proxy["proxy.ts<br/>session refresh, route guard"]
    Pages["App Router pages + server actions"]
    API["Route handlers<br/>/api/webhooks/*, /api/auth/send-sms-hook"]
    Lib["/lib domain modules<br/>pricing · orders · shipping · fx · catalog · ai"]
  end

  subgraph Supabase["Supabase (EU)"]
    Auth["Auth (phone OTP)"]
    PG[("Postgres + RLS + pgvector")]
    Storage["Storage (private buckets)"]
  end

  Inngest["Inngest<br/>workflows, crons, retries"]
  WA["Meta WhatsApp Cloud API"]
  Paystack["Paystack"]
  OR["OpenRouter (LLMs, embeddings, web tools)"]
  Catalog["Catalogue API provider"]

  UI --> Proxy --> Pages --> Lib
  Lib --> PG
  Lib --> Storage
  Pages --> Auth
  Auth -- "Send SMS hook" --> API
  API -- "OtpSender" --> WA
  Paystack -- "webhook (HMAC SHA512)" --> API
  WA -- "status + inbound webhook" --> API
  Lib --> Paystack
  Lib --> OR
  Lib --> Catalog
  Lib -- "events" --> Inngest -- "steps" --> Lib
  Inngest --> WA
```

## Principles

- Every external service sits behind an interface with a mock implementation; the mock is the default.
- Business logic (pricing, shipping, order state machine, URL parsing) is pure and unit tested.
- Money is integer minor units with the currency beside it.
- Webhooks verify signatures and are idempotent (`webhook_events`).

## Folder map

| Path | Purpose |
| --- | --- |
| `app/` | Routes: customer app, `/admin`, API routes, webhooks |
| `components/` | UI (`ui/` = shadcn-style primitives) |
| `lib/db` | Drizzle schema and client |
| `lib/auth` | OTP senders, login validation, session helpers |
| `lib/whatsapp` | Cloud API client, template registry, webhook (delivery statuses + inbound messages), inbound assistant and staff replies, Markdown → WhatsApp text |
| `lib/notifications`, `lib/jobs` | WhatsApp notification queue/delivery; job publishing (inline or Inngest), quote/FX sweeps |
| `lib/analytics` | PostHog (client, lazy) and server events; Sentry set-up lives in `instrumentation*.ts` |
| `lib/receipts` | Signed receipt links and PDF receipts |
| `lib/ai` | FaBra Assistant: LLM client (OpenRouter + mock), prompts, tools, agent loop, limits, usage |
| `lib/kb` | Knowledge base: chunking, embeddings, hybrid search, gaps |
| `content/kb` | Starter knowledge-base articles (drafts, [VERIFY] placeholders) |
| `lib/pricing`, `lib/shipping`, `lib/orders`, `lib/fx`, `lib/catalog`, `lib/payments`, `lib/partners`, `lib/admin` | Domain modules (added milestone by milestone) |
| `inngest/` | Inngest functions (notifications with retries, crons), served at `/api/inngest` |
| `supabase/` | Local Supabase config and migrations |
| `tests/` | `unit`, `integration`, `e2e`, MSW handlers |

## Runtime safeguards

- Security headers and CSP in `next.config.ts`; see `docs/security-review.md`.
- Client database roles can read their own rows (RLS) but write only profile name/email/opt-in, addresses and cart; everything else goes through server code.
- Rate limits (`lib/rate-limit.ts`, Postgres table `rate_limits`) on OTP, quotes, checkout, estimates, leads, uploads, chat and data export.
- Sentry and PostHog load only when their keys are set, after the page is idle, so they never count against the first-load budget.
