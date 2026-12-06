# STAGE 1 REPORT — WORLD WAR III: DOMINION

Date: 2026-12-06 · Deployment: Cloudflare Free Tier · Cost: $0

## 1. Live URLs

| Surface | URL |
| --- | --- |
| Player (game) | https://dominion-player.z-e-u-s-r2oat3.workers.dev |
| Admin (DOMINION CONTROL) | https://dominion-admin.z-e-u-s-r2oat3.workers.dev |
| Health | `/api/health` · readiness/DB `/api/ready` |

The account has no domain; `workers.dev` is the free Cloudflare-only hostname. A custom domain can
be attached later without code changes.

## 2. What is actually built and working

**Player**
- Account creation and login. The browser derives the key (PBKDF2-SHA256, 310k) and the server
  stores only `HMAC(pepper, salt:key)`; the password is never sent.
- 196 real countries with Persian names, flags, population, GDP, continent and a derived
  resources profile. Reference data is separated from balance data in the importer.
- Country selection with search, continent filter, “free only”, detail sheet, 5-axis resource
  profile and atomic claim (unique owner index + conditional update + ownership history).
- Command centre: treasury, daily budget balance, stability/satisfaction, the five most important
  alerts, active construction/research, strategic resources with net flow and days of cover,
  world news derived from persisted events, and the player’s economic rank.
- Continuous economy: production, consumption, energy deficit penalty, treasury revenue/cost,
  stability and satisfaction drift. Accrual is computed from trusted timestamps with a 72-hour cap
  and an optimistic guard so concurrent reads cannot double-apply.
- Construction: 6 facility families, 5 levels, money + steel + rare-material costs reserved at
  order time, real-time completion, level effects on output.
- Research: 8 technologies with prerequisites-free tiers, real modifiers (energy, steel, food, oil,
  tax, global), one active project, completion persisted.
- Market: player-only order book for 6 resources, escrow of money (buy) and goods (sell), partial
  fills, maker pricing, 0.6% seller fee, cancel/refund, per-resource lock to serialise matching,
  trade events and honest empty states.
- World: news feed from `game_events`, economic rankings, settings, attribution and data sources.
- Mobile-first Persian RTL UI, bottom navigation, sheets, 44 px targets, reduced-motion support,
  original visual language (charcoal/navy, brass, crimson), self-hosted Vazirmatn (108 KB).

**Admin (independent)**
- Separate Worker, origin, cookie (`__Host-dmn_admin`), session table and code path.
- One-time bootstrap (token from a Worker secret) creating a Super Admin with mandatory TOTP
  (secret encrypted with AES-GCM).
- Overview (users, owned/unowned countries, total treasury, 24 h trades, active construction and
  research, recent admin actions), user search and suspend/reactivate with reason, owned-country
  table, configuration registry (validated ranges, reason, audit), audit log.
- Every mutation writes `admin_audit`.

**Infrastructure**
- Monorepo: `packages/core` (pure domain/data/contracts), `apps/web`, `apps/player-worker`,
  `apps/admin-web`, `apps/admin-worker`.
- One D1 database, two Workers, static assets served by the Workers.
- Security headers/CSP on both Workers, structured error handling, request IDs, DB readiness.

## 3. Verified test results

Local (`wrangler dev` + local D1):

```
ready { status: 'ready', countries: 196 }
registered smoke_cjt9o
claimed آرژانتین
treasury 13661957832 gdp 683097891619 resources 6
build started { money: 2732392566, steel: 16701, rare: 0, hours: 6 }
research started energy_grid
market sells 1 mine 1
tax 2200 orders 1 research energy_grid
news 2
SMOKE OK
```

Production (same script against the deployed Worker):

```
ready { status: 'ready', countries: 196 }
registered smoke_33qjh
claimed آرژانتین
build started ... research started energy_grid ... market sells 1 mine 1 ... SMOKE OK
```

The production test account, its country, ledgers and events were then deleted; the live world has
**0 users and 0 owned countries** at hand-off.

Build sizes (gzip): player JS ≈ 127 KB, CSS ≈ 5 KB; admin JS ≈ 117 KB; fonts 108 KB total.
TypeScript strict typecheck passes for player worker, admin worker, web and admin web.

## 4. Visual QA evidence

`docs/design/evidence/` contains real browser screenshots (headless Chromium, RTL, Persian):

- `login-390.png`, `login-1440.png`
- `player-360-dashboard.png`, `player-360-economy.png`, `player-360-market.png`, `player-360-world.png`
- `player-390-dashboard.png`
- `player-1440-dashboard.png`, `player-1440-economy.png`, `player-1440-market.png`
- `admin-setup-1440.png`, `admin-390.png`

Fixes made after the first render: removed a duplicated currency label, replaced raw machine keys
with Persian names in construction/news, fixed RTL bidi for prices, redesigned the order-book
headers, fixed desktop sidebar overflow, and shortened KPI labels.

## 5. Admin hand-over (do this once)

1. Open `https://dominion-admin.z-e-u-s-r2oat3.workers.dev`.
2. The one-time token is stored **outside the repository** at
   `/home/amin/dominion-admin-bootstrap.txt` (mode 600). It is not in git, not in this report.
3. Enter the token, your e-mail, a strong password, and **save the displayed TOTP secret** in an
   authenticator app before submitting.
4. After the Super Admin exists, `/setup` is closed permanently. Delete the token file.
5. Rotate `ADMIN_BOOTSTRAP_TOKEN` in Cloudflare once setup is confirmed.

## 6. Known limitations (honest)

- **No e-mail verification or password reset** (free tier has no mail sender). Account recovery is an
  operator action. Multi-accounting is only slowed by rate limits and the one-country-per-user rule.
- **Polling, not WebSockets** (25 s) — no live push yet.
- **No military/territory/diplomacy gameplay yet.** Navigation does not pretend otherwise.
- **D1, not MySQL.** Portable by design (`docs/FREE_TIER_ARCHITECTURE.md`), but the production
  database is SQLite-dialect.
- **One region per country** at MVP; province-level territory is Stage 3.
- Free-plan ceilings (100k requests/day, 10 ms CPU) make this a small-community launch, not a
  5,000-concurrent production target.
- Admin TOTP/audit are functional but the audit hash-chain and second-admin approval workflow are
  not implemented yet.
- The current world is live and unreset; any test account would persist, so tests use a disposable
  user and clean up.

## 7. Repository and next stage

The code is committed to a private GitHub repository (see final chat report for the exact name and
push status). Next stage per the roadmap: world consistency cron, daily fiscal settlement, full
building/research catalogue, then military/territory/diplomacy. Before any public launch: Workers
Paid or request-budget controls, e-mail verification, and the MySQL migration plan.
