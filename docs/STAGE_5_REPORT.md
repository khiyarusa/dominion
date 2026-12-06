# STAGE 5 REPORT — HARDENING, VERIFICATION, LAUNCH READINESS

Date: 2026-12-06 · Cloudflare Free Tier · $0 · production world is empty and clean.

## 1. Security and concurrency probes (9/9 passed)

`scripts/security-concurrency.mjs` against a fresh local world:

| Check | Result |
| --- | --- |
| CSRF blocks a command without the header | PASS |
| IDOR: another player cannot cancel my market order | PASS |
| IDOR: a third country cannot accept a diplomatic offer | PASS |
| Chat: another player cannot delete my message | PASS |
| Rate limit rejects rapid chat | PASS (2 rejects) |
| Player session cannot call the admin API | PASS (401) |
| Concurrent claim of one country: exactly one winner | PASS (1/2) |
| Concurrent duplicate build: one active order | PASS |
| Concurrent treaty accept: one success | PASS (1/2) |

## 2. Data integrity

`GET /api/reconcile` (admin, read-only) on a world exercised by smoke, war, social and security
tests:

```
reconcile { ok: true, failed: 0, checks: [] }
```

It verifies:

- `financial_ledger` signed sum equals `country_state.treasury` for every country
- no owned country without an owner, no unowned country with one
- no economic state or army rows for dormant (unowned) countries
- ownership history matches current ownership
- no market order filled beyond its quantity
- order `filled` equals the sum of its fills
- region control stays in 0…10000
- no active operation without a region

To make the ledger check meaningful, every money mutation now writes a ledger row: claim/reset,
continuous budget, construction, research, recruitment, operation launch, alliance creation, market
escrow, market settlement/refund and cancel. This exposed and fixed three real bugs:

1. **Refund paths could mint money** if a conditional deduction lost a race (build, research,
   recruit). They now refund only the components that actually changed.
2. **Chat rate limit was off by one** and rejected the first message.
3. **Market cancel raced matching**; cancels now take the same per-resource lock and re-read the
   order.

## 3. Backup and restore drill (real)

1. `wrangler d1 export dominion-db --remote` → 286 KB SQL containing schema + 196 countries +
   980 regions + config.
2. Created a fresh D1 `dominion-restore-test`.
3. Imported the export with `wrangler d1 execute --file`.
4. Verified: **196 countries, 980 regions, 7 config rows, 0 users**.
5. Deleted the test database.

Procedure and verification queries: `docs/BACKUP_RESTORE.md`. `scripts/backup-d1.sh` automates
export → gzip → SHA-256.

## 4. Performance (measured, honest scope)

Production burst (`/api/health`, `/api/ready`, `/api/countries`), 300 requests, concurrency 20:

```
wall 899 ms · 334 req/s · p50 44.8 ms · p95 131.6 ms · p99 245 ms · 0 errors
```

Local dev harness (2 vCPU, local D1) for the same workload: p95 ≈ 1.7 s — *not* representative of
the edge and reported only to show why the dev box cannot host a meaningful load test.

**Not yet proven:** 500 concurrent authenticated users / 5,000 connections. That requires a staging
world plus a load generator; the free plan's 100k req/day and this 2-vCPU box make a local result
misleading. This remains the main launch gate.

## 5. Automated quality gates

- `pnpm -r typecheck` — all five workspaces, strict TypeScript: pass.
- `pnpm -r test` — **14/14** unit tests (economy, territory, battle RNG, pricing, KDF, HMAC,
  sessions, TOTP).
- GitHub Actions CI (`.github/workflows/ci.yml`): frozen install, typecheck, tests, both web builds,
  `wrangler deploy --dry-run` for both Workers (no credentials).
- No secret in git: `.secrets.env`, `.dev.vars`, `.cache`, `node_modules`, `dist` are ignored and
  `git grep` over the tree finds no Cloudflare token/key fragments.

## 6. Visual QA

Captured with real headless Chromium at 360×760, 390×844, 768×1024 and 1440×900, Persian RTL:
`docs/design/evidence/` (dashboard, economy, market, military, diplomacy, world/chat, profile,
login, admin overview/world/analytics). Fixes made after review: RTL bidi for money, duplicated
currency label, raw machine keys replaced with Persian names, desktop sidebar overflow, nav icon
clarity, Persian numerals in profile/badges, compact analytics bars.

## 7. Acceptance status vs the original specification

| Area | Status | Note |
| --- | --- | --- |
| One persistent human-only world | ✅ | 196 countries, unique owner, dormant unowned |
| No NPC/AI countries | ✅ | no simulation of unowned countries |
| Continuous time | ✅ | timestamp accrual, lazy ticks |
| Economy, construction, research | ✅ | 6 buildings / 8 techs (not the full 14/48 catalogue) |
| Player-driven market | ✅ | escrow, partial fills, fees, cancel |
| Hybrid warfare | ✅ | phased ops, 5-min ticks, decisions, deterministic replay |
| Territory | ✅ | 5 regions/country, occupation, capitulation, peace return |
| Diplomacy / alliances | ✅ | NAP, ceasefire, peace; alliances with roles |
| Social | ✅ | global/alliance/DM chat, reports, moderation, profiles |
| Admin platform | ⚠️ | separate app/auth/TOTP/audit/analytics/announce/pause; **single role, no fine-grained RBAC yet** |
| Realtime | ⚠️ | polling (8–30 s), no WebSockets |
| MySQL + VPS parity | ⚠️ | D1 dialect by owner decision; MySQL/VPS design documented, `node-server` not built |
| Hero artwork | ⚠️ | cinematic UI uses flags/texture; the 8 generated hero images are not in this build |
| Load/restore/security | ✅ partial | 20-concurrency burst, restore drill, 9 probes; sustained 500-user test pending |

## 8. Known limitations (unchanged or new)

- Workers Free: 100k req/day, 10 ms CPU, 5 cron slots already consumed by other projects → no
  scheduled ticks, no queued jobs, polling only.
- No e-mail verification or password reset (no mail sender on the free plan).
- Admin RBAC is a single `super_admin` role; permission keys are designed but not split into roles.
- No real 500-user / 5,000-connection load test; no Lighthouse run on a real low-end Android device.
- No WebSocket presence/typing indicators.
- Defeat resets the country to an unowned slot immediately (no 24 h cooldown table yet).

## 9. Launch checklist

| Item | Status |
| --- | --- |
| Credentials rotated after leaked-in-chat hand-off | **owner action pending** |
| Admin bootstrap + TOTP completed | **owner action pending** |
| Domain attached (optional, free `workers.dev` works) | pending owner |
| Workers Paid decision (cron + realtime + request budget) | pending owner |
| Sustained load test on staging | pending |
| Real-device mobile QA (low-end Android) | pending |
| Restore drill | ✅ done |
| Security/concurrency probes | ✅ done |
| CI green | ✅ designed and run locally | |
