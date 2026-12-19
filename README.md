# Ender's AutoSell

A Vercel-ready Next.js app for selling DonutSMP coins for Litecoin (LTC) or Solana (SOL) through AutoSell's API, and buying DonutSMP coins with crypto through AutoBuy's API (Quick Buy).

Visitors can browse live rates, limits and anonymous recent payouts on the marketing page, or use the public Quick Buy page to buy DonutSMP coins with crypto. To sell, they create a free account, link their DonutSMP Minecraft usernames with payout wallets, and use a private dashboard to get in-game `/pay` commands, follow payouts live and review their own transaction history.

## Features

- **Marketing page** — live rate, limits, coin availability and recent payouts (coin, amount and time only — never usernames), how-it-works and FAQ.
- **Accounts** — username + password sign up, sign in and sign out, with session cookies.
- **Dashboard** — a private hub with three shortcuts: quick sell, linked accounts and transactions. Account overview, session sign-out and live AutoSell status stay one click away.
- **Quick sell page (`/sell`)** — a dedicated selling page: pick any linked Minecraft account, add another account or a missing LTC/SOL wallet, enter an amount and get the live in-game `/pay` command with order tracking.
- **Quick Buy page (`/buy`)** — buy DonutSMP coins with crypto through AutoBuy: live selling status, coin picker from the live status, exact Minecraft username, optional fixed amount in the selected coin, a real invoice with address, maximum and expiry countdown, and live order tracking. No website account is required; signed-in visitors can pick from their own linked usernames. Guests get an httpOnly buyer cookie so only they can read their order.
- **Linked accounts page (`/accounts`)** — a dedicated account page: link new usernames, add or edit LTC/SOL payout wallets, change the preferred payout coin, copy wallets and unlink accounts.
- **Transactions page (`/transactions`)** — a dedicated history page: every sale and payout from your linked accounts with per-account filtering, live order status and manual refresh.
- **Multiple linked Minecraft accounts (payment first)** — each account can hold one wallet per coin (LTC/SOL) and a preferred payout coin. Add as many Minecraft accounts as you need from the linked accounts page or quick sell; every coin option appears for each account. To link a new account, the player must first make a real in-game payment from it (a real sale paid to the saved wallet) and can choose their own linking payment amount within the live minimum and per-payment maximum, so they can sell more than the minimum while linking. AutoSell's `/pay` verification-code flow is still handled when AutoSell requires it. Wallet edits and adding a missing wallet for an account you already own are immediate.
- **Privacy** — usernames and sales history are only returned to the signed-in owner. There is no public transaction lookup, and public activity never includes usernames. Quick Buy orders are bound to the account or anonymous buyer cookie that created them; unknown and unowned order IDs return the same 404 without contacting AutoBuy.
- **Real instructions only** — selling always checks a fresh live status first and never creates a payment command while AutoSell is not buying. Quick Buy likewise checks a fresh AutoBuy status before creating an invoice, never when `selling:false`, rejects non-awaiting or expired payments in the UI, and warns clearly when an amount is above the invoice max. No transactions, prices or statuses are simulated.

## Tech stack

- Next.js `16.5.2` (App Router) + React `19.3.1` + TypeScript
- Custom CSS in `app/styles/`
- Upstash Redis (`@upstash/redis`, REST API) for accounts, sessions, linked usernames, payment claims and rate limits — auto-detects the database connected to your Vercel project, with an in-memory fallback for local `npm run dev`
- `lucide-react` icons, `server-only` for server modules

## Local development

Requirements: Node.js `>= 20.9.0`.

```bash
npm install
# create .env.local containing at least:
# AUTOSELL_API_KEY=asx_your_api_key_here
# AUTOBUY_API_KEY=abx_your_api_key_here   (needed for Quick Buy /buy)
npm run dev
```

Open http://localhost:3000.

When no Upstash credentials are found, `npm run dev` uses a temporary in-memory store (data resets whenever the dev server restarts). To use the database already connected in Vercel locally, link the project once and pull its variables (or run `npm run env:pull`):

```bash
npx vercel link
npm run env:pull   # writes the Vercel Development variables into .env.local
```

Make sure the Upstash store is connected to the project's **Development** environment (Vercel: project → Storage → your Upstash store → Connect Project). You can also set `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` manually in `.env.local`.

### Production build locally

`next start` runs with `NODE_ENV=production`, so Upstash credentials are required (the in-memory fallback is refused in production):

```bash
# in .env.local (or your shell):
# UPSTASH_REDIS_REST_URL=https://your-db.upstash.io
# UPSTASH_REDIS_REST_TOKEN=your_upstash_rest_token
npm run build
npm start
```

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `AUTOSELL_API_KEY` | Yes | AutoSell upstream API key. **Server-side only** — never prefix with `NEXT_PUBLIC_`. |
| `AUTOBUY_API_KEY` | Yes for Quick Buy | AutoBuy upstream API key (`abx_...`). **Server-side only** — sent as an `Authorization` header and never exposed to the browser, URLs or logs. |
| Upstash database | Production (optional in `npm run dev`) | **No manual setup on Vercel** — connecting an Upstash Redis store to the project injects the credentials and the app finds them automatically. Locally, run `npm run env:pull` or set one of the pairs below. |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | No | Credentials injected by the Vercel-connected Upstash store. Preferred over manually-added variables when both exist. |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | No | Standard Upstash REST pair, used when no Vercel-connected pair is present. |
| `<PREFIX>_KV_REST_API_URL` / `<PREFIX>_KV_REST_API_TOKEN` | No | Custom-prefixed Vercel connection names, detected automatically. |
| `<PREFIX>_UPSTASH_REDIS_REST_URL` / `<PREFIX>_UPSTASH_REDIS_REST_TOKEN` | No | Custom-prefixed Upstash names, detected automatically. |
| `KV_PRD_REST_API_URL` / `KV_PRD_REST_API_TOKEN` and other `<PREFIX>_REST_API_URL` / `<PREFIX>_REST_API_TOKEN` pairs | No | Older Vercel KV custom prefixes, detected automatically when pointing at Upstash. |
| `REDIS_URL` / `KV_URL` (or prefixed variants) | No | Last-resort fallback for managed Upstash hosts: the REST URL and token are derived from the connection URL. |
| `AUTOSELL_API_BASE_URL` | No | Server-side override of the AutoSell upstream API base URL (staging / local mock testing). Leave unset in production. |
| `AUTOBUY_API_BASE_URL` | No | Server-side override of the AutoBuy upstream API base URL (staging / local mock testing). Leave unset in production. |

See `.env.example`. Put local secrets in `.env.local` — it is git-ignored. When the app starts using the database it logs `Using the Upstash Redis database from <VARIABLE NAMES>` (never the URL token or credentials), so you can confirm which connection was picked up.

## Deploying to Vercel

1. Connect an Upstash Redis database to the project: Vercel dashboard → **Storage** → your Upstash store → **Connect Project** (choose Production, Preview and Development). If you do not have one yet, create **Upstash for Redis** from the Vercel Marketplace, or pick an existing database in the [Upstash console](https://console.upstash.com). Do not rename or copy the generated variables — the app reads them automatically, even when a custom prefix is used.
2. Push this repository to GitHub and import it in Vercel (or run `vercel`).
3. Add `AUTOSELL_API_KEY` and `AUTOBUY_API_KEY` in **Project → Settings → Environment Variables** (for Production and Preview as needed). No database variables are needed on Vercel.
4. Deploy (or redeploy if the store was connected after the last deployment, so the new environment variables are available). Keys (`eas:*`) are created on first use — no schema or migration step is required.
5. For local development against the same database, run `npx vercel link` then `npm run env:pull` once.

Build command: `npm run build` · Start command: `npm start` · Node.js `>= 20.9.0`.

## Security

- **Passwords** — hashed with Node `crypto.scrypt` (`N=32768, r=8, p=1`, 64-byte key, random 16-byte salt). Plain-text passwords are never stored or logged.
- **Sessions** — random 256-bit tokens in an `httpOnly`, `SameSite=Lax`, `Secure` (in production) cookie named `enders_autosell_session`. Only the SHA-256 hash of a token is stored. Sessions last 30 days, are renewed for active users and capped at 12 per account.
- **Login protection** — generic "Invalid username or password" errors, timing-equalised unknown-user checks, and account lockout for 15 minutes after 5 failed attempts. IP-based rate limits apply to signup (`8/hour`) and login (`20/15 min`).
- **CSRF** — every state-changing request (POST/PUT/DELETE) must include the header `X-Requested-With: enders-autosell` (added automatically by `apiFetch`) and, when sent by the browser, a same-origin `Origin` / `Sec-Fetch-Site`.
- **Rate limiting** — Upstash Redis fixed-window limits (`INCR` + `PEXPIRE`) work across serverless instances for signup, login, username lookups (`40/min`), username/wallet writes (`15/10 min`), coin changes (`30/10 min`), unlinking (`15/10 min`) and sells (`20/min`). Hot public endpoints (`/api/status`, `/api/activity`, `/api/autobuy/status`) also use an in-memory limiter. Quick Buy invoice creation is limited to `10/min` per account/IP and order polling to `120/min` per owner; upstream `429` responses are passed through with `Retry-After`. `429` responses include `Retry-After`.
- **Authorization** — `/api/igns`, `/api/sales`, `/api/sales/[id]` and `/api/sell` require a session. Sales and history are filtered to IGNs linked to the signed-in account; other accounts' records return `404`. Quick Buy orders can only be read by the signed-in account that created them or by the browser holding the anonymous httpOnly `enders_autobuy_buyer` cookie (only its SHA-256 hash is stored, TTL 7 days with the order binding).
- **Headers** — `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Strict-Transport-Security`; `/api/*` responses are `no-store`.
- **Secrets** — the AutoSell API key is only read in `lib/server/autosell.ts` and the AutoBuy API key only in `lib/server/autobuy.ts`, both on the server. The AutoBuy key is sent only in the `Authorization: Bearer` header (never in a URL, client bundle, response or log); `401`/`403` upstream credential failures are returned as a sanitized `502 upstream_auth_failed`. Only known, sanitized AutoBuy fields are forwarded to the browser, and the browser only calls same-origin `/api/*` routes.

## API surface (same-origin)

| Route | Auth | Notes |
| --- | --- | --- |
| `GET /api/status` | Public (fresh requires session) | Live AutoSell status, cached 3s. `?fresh=1` forces an upstream check. |
| `GET /api/activity` | Public | Recent paid payouts: coin, amount, crypto amount, USD, time. No usernames. |
| `GET /api/autobuy/status` | Public | Sanitized live AutoBuy selling status (price, stock, max per invoice, offered coins, pause reason), cached 3 seconds with in-flight dedupe and an in-memory 90/min limiter. |
| `POST /api/autobuy/orders` | Public (session or guest cookie) | Fresh AutoBuy status check → refuses while `selling:false` → validates IGN, offered coin and optional fixed amount in the selected coin → creates a real invoice. Binds the order ID to the signed-in account or an anonymous httpOnly buyer token hash. Limited to 10/min per account/IP. |
| `GET /api/autobuy/orders/[id]` | Owner (session or guest cookie) | Poll one own AutoBuy order. Unknown and unowned IDs return the same `404 order_not_found` without calling AutoBuy. Limited to 120/min per owner. |
| `POST /api/auth/signup` | Public | Create account + session. |
| `POST /api/auth/login` | Public | Sign in + session. |
| `POST /api/auth/logout` | Session | Destroy current session. |
| `GET /api/igns` | Session | List own linked usernames; `?ign=` checks one username (and auto-links once the required payment has arrived) without exposing other accounts' wallets. |
| `POST /api/igns` | Session | Register the wallet through AutoSell and start linking: new usernames accept an optional `amount` (coins, e.g. `"150m"`) validated against fresh live limits and return `status: "payment_required"` with the exact in-game `/pay` command (or `verification_required` when AutoSell asks for its code first). Only owned usernames update immediately. |
| `DELETE /api/igns/[ign]` | Session | Unlink own username from the account and AutoSell. |
| `PUT /api/igns/[ign]/coin` | Session | Change the preferred payout coin for an owned username. |
| `POST /api/sell` | Session | Fresh status check → upstream `POST /sell`; returns a payment command only when `buying:true`. Supports `Idempotency-Key`. |
| `GET /api/sales` | Session | Own sales: `?ign=&since=&coin=` for live tracking, `?ign=` history, or `?limit=` recent across own IGNs. |
| `GET /api/sales/[id]` | Session | One sale, only if it belongs to an owned username. |

## Project structure

```
app/
  page.tsx                 Marketing landing page
  login/, signup/          Account pages
  dashboard/               Signed-in dashboard hub (server component shell)
  accounts/                Dedicated linked Minecraft accounts page
  transactions/            Dedicated transactions page
  sell/                    Dedicated quick sell page (server component shell)
  buy/                     Public Quick Buy page (server component shell)
  api/                     Route handlers (auth, igns, sell, sales, status, activity, autobuy)
  styles/                  base, sell, tracker, buy, sections, auth, dashboard, responsive
components/
  auth/                    Login/signup forms and aside
  buy/                     Quick Buy form, live status polling and AutoBuy invoice tracker
  dashboard/               Page clients, reusable account linker, account manager, history
  sell/                    Quick sell page client/wizard, verification card, order tracker
  ...                      Landing sections and shared brand/icon components
hooks/                     useTrackedOrders, useSellInstructions, useAutoBuyStatus, useCooldown, useNow
lib/
  server/                  Server-only: db, auth, security, account-igns, autosell, autobuy, autobuy-owners, http
  ...                      Shared types, formatting, validation, API client
public/                    Static assets (logo at /ender-autosell.webp)
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Production build |
| `npm start` | Start the production server |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript check (`tsc --noEmit`) |
