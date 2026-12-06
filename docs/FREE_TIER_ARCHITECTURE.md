# FREE-TIER ARCHITECTURE (owner directive, 2026-12-06)

The owner approved a fully free, Cloudflare-only deployment (D1–D6). This document records the
resulting deviations from the original plan in `ARCHITECTURE.md` / `DATABASE_DESIGN.md`, why they
were made, and exactly how the product moves back to MySQL + paid infrastructure without a rewrite.

## 1. What changed

| Original plan | Shipped now | Reason |
| --- | --- | --- |
| MySQL 8.4 + Hyperdrive | **Cloudflare D1 (SQLite)** | No free, publicly reachable MySQL exists. Hyperdrive needs an origin DB; Cloudflare-only + zero cost ⇒ D1. |
| Workers Paid ($5) | **Workers Free** | Owner declined all spend. Free tier: 100k req/day, 10 ms CPU, 3 MiB script. |
| `game.<domain>` / `admin.<domain>` | **`*.workers.dev`** (two Workers) | Account has no zone; a custom domain costs money. GitHub holds the code, Cloudflare serves the app. |
| Server-side Argon2id | **Client-side PBKDF2 (310k) + server HMAC pepper** | 10 ms CPU cannot hash a password safely. The browser derives a 256-bit key; the Worker only HMACs it (~0.1 ms). Password never leaves the device. |
| Email verification / reset | **Not available** | No free transactional e-mail from Cloudflare. Accounts are password-only; recovery is an operator-assisted action. Documented limitation. |
| Queues + Durable Objects + WebSockets | **HTTP + polling (25–30 s)** | Keeps within free CPU/quotas and avoids a dependency that may be plan-gated. Battle ticks, notifications and market updates are polled. |
| Separate MySQL users for player/admin | **Same D1, isolated Workers** | D1 has no per-table users. Isolation is by separate Worker, origin, cookie, session table and code path; admin routes exist only in `dominion-admin`. |
| Cron triggers | **Lazy ticks on read** | The account already uses its 5 free cron slots in other projects. Operation ticks run when a player opens the dashboard/military page; the scheduled handler is implemented for a future paid plan. |

## 2. Data model portability

- SQL uses portable constructs: `INTEGER`, `TEXT`, `?` placeholders, explicit columns, no
  SQLite-only functions in hot paths (only `MAX()` scalar and `INSERT … ON CONFLICT`).
- `apps/player-worker/migrations/0001_init.sql` is the **SQLite dialect**. The MySQL version will be
  generated from the same entity list in `DATABASE_DESIGN.md`; the domain/services never see SQL.
- Repository boundaries are already in place: routes call `db.ts` helpers and `settle.ts`/`market.ts`;
  swapping D1 for `mysql2` means re-implementing those modules, not the game rules.
- Money is `INTEGER` centi-IRU and resources `INTEGER` milli-units in both dialects; no floats.

## 3. Free-tier limits and what they mean

| Limit | Value | Impact | Mitigation |
| --- | --- | --- | --- |
| Requests/day | 100,000 | ~4,100 req/hour; a 500-player world polling every 25 s would exceed it | Increase polling interval, add conditional requests/ETag, move to Paid before public launch |
| CPU/request | 10 ms | No server-side password hashing, no heavy SSR | Client KDF, small JSON, precomputed domain math |
| D1 writes | ~100k/day | Each dashboard refresh may write one accrual row | Only settle if ≥30 s elapsed; batch per request; daily settlement later |
| D1 storage | 5 GB | Ledgers grow; fine for a long time | Archive old ledger rows to R2/JSON later |
| Worker size | 3 MiB (free) | Current bundle ≈ 130 KB gzip | Keep dependencies minimal |
| Workers | 100 | We use 2 | — |

**Honest conclusion:** this deployment is a real, playable product for a small community, but it is
not a 5,000-concurrent-user production target. The upgrade path is a billing switch, not a rewrite.

## 4. Security posture of the free build

- Sessions: opaque 32-byte token, SHA-256 at rest, `HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS,
  `__Host-` prefix in production, 30-day rolling.
- CSRF: server-stored token compared on every mutation + origin check on HTTPS.
- Password: never transmitted; PBKDF2-SHA256 310k in the browser; server stores
  `HMAC-SHA256(pepper, salt:key)`. A stolen DB cannot be attacked with a password list without also
  stealing the pepper and re-deriving each user's key.
- Rate limits: D1 fixed-window on register/login/claim.
- Admin: separate Worker, separate cookie table, TOTP (RFC 6238) with AES-GCM-wrapped secret,
  one-time bootstrap token, audit log on every mutation.
- CSP, HSTS, `nosniff`, `DENY` framing, no third-party scripts.

Known gaps (tracked for Stage 2/5): no e-mail verification (multi-accounting is limited only by
rate limits + one-country-per-user), no password reset, no WebSocket origin enforcement (no
WebSockets yet), admin TOTP secret and audit chain are not yet hash-chained.

## 5. Migration to MySQL / VPS / paid Cloudflare

1. Provision MySQL 8.4; apply the generated MySQL schema; import from D1 via a scripted exporter
   (JSON per table, ordered by FK).
2. Implement `mysql` variants of `db.ts`, `settle.ts`, `market.ts` (same function signatures).
3. Add `Hyperdrive` binding (Cloudflare) or a `mysql2` pool (VPS); keep `apps/*-worker` thin.
4. Switch password hashing to Argon2id server-side and transparently rehash on next login
   (`algo` column already exists in the design; the D1 table can add it before migration).
5. Turn on Workers Paid; enable Queues, Durable Objects and WebSockets; move polling to push.
6. Point `game.` / `admin.` custom domains at the Workers.
7. Run the reconciliation suite before switching DNS.

## 6. Cost ledger

Everything deployed is on free tiers: Workers Free (2), D1 Free (1 database), static assets, and
GitHub private repo. No R2, no Queues, no paid plan, no domain. Recurring cost: **$0**.
