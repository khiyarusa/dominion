# STAGE 4 REPORT — LIVE WORLD, SOCIAL & OPERATIONS

Date: 2026-12-06 · Cloudflare Free Tier · $0

## 1. Shipped

**Communication**
- Global chat, alliance chat and direct messages (by country), stored in `messages` with
  conversation keys. 280-character cap, control-character stripping, duplicate suppression,
  1 message / 6 s per user, server-side CSRF.
- Soft delete of your own message within 5 minutes; report another player's message with a reason.
- Admin moderation: report queue with resolve/dismiss, and forced deletion of any message (audited).

**Profiles**
- Country profile: identity, owner, GDP rank, stability band, army band (never exact enemy numbers),
  alliance tag, treaty count, regions with occupation state, recent public events, and an explicit
  “intel is approximate” note.
- Player profile: handle, joined date, reputation, messages, country and economic rank.
- Rankings rows open the country profile; chat participants expose their country.

**Onboarding**
- Dashboard checklist derived from real state: first building, first unit, first market order,
  first research. No fake progress, no reward economy.

**Admin (DOMINION CONTROL)**
- Analytics: active users 24 h, owned countries, trade and battle counts 24 h, active treaties,
  messages 24 h, total treasury, 7-day signup chart, top-10 countries by GDP.
- World announcements: title + body + audience (`all` / commanders only), delivered as in-app
  notifications and a public world event, with recipient count and audit trail.
- Moderation: report queue, resolve/dismiss with note.

**Engineering**
- 14 unit tests (Vitest) over the domain: energy-shortage production penalty, military upkeep,
  territory control factor, deterministic battle RNG, readiness superlinearity, unit/building
  pricing, client-KDF determinism, HMAC/session hashing, TOTP verification.
- GitHub Actions CI: install (frozen lockfile), typecheck every workspace, tests, both web builds,
  and `wrangler deploy --dry-run` for both Workers (no credentials needed, no deploy).
- Backup: `scripts/backup-d1.sh` (remote D1 export → gzip → SHA-256) and
  `docs/BACKUP_RESTORE.md` with a verified restore procedure. Local export produced a complete
  191 KB schema+data SQL file.

## 2. Verified (real output)

Local social flow:

```
claimed اتحاد قُمُر
onboarding { built: false, army: false, traded: false, researched: false }
chat channels { global: true, alliance: false, dmTargets: [...] }
messages 1  last "سلام به همه فرماندهان…"
country profile { owner: 'social_gkuof', army: 'بی‌ارتش', regions: 5, rank: 8 }
player profile { handle: 'social_gkuof', country: 'اتحاد قُمُر', rank: 8 }
self report blocked true
after delete 0
SOCIAL SMOKE OK
```

Admin analytics + announcement + moderation:

```
analytics { active24h, owned: 8, trades: 0, treaties: 4, messages: 0, top: 8 }
announce recipients 8
reports 0
chat moderation messages 1
ADMIN OPS OK
```

Production: the same social flow passed against `dominion-player…workers.dev`; the test account,
country, messages and notifications were then deleted. Production state after cleanup:
**0 users, 0 owned countries, 0 visible messages**.

Unit tests: `Test Files 2 passed · Tests 14 passed`.
CI dry-run: both Workers bundle successfully without credentials.

## 3. Visual evidence

`docs/design/evidence/`:
- `player-360-world-chat.png` (global chat, channel chips, unread badge)
- `player-360-world-profile.png` (country profile sheet from rankings)
- `player-360-dashboard.png` (onboarding checklist + 5-tab nav)
- `admin-analytics-1440.png`, `admin-world-1440.png`, `admin-overview-1440.png`

## 4. Deliberate limitations

- **No WebSockets.** Chat polls every 8 s, dashboards every 25–30 s, battle ticks run lazily when a
  participant opens the dashboard/military page. The account's 5 free cron slots are used by other
  projects, so scheduled ticks are disabled. Paid plan enables real push and cron without code
  changes to the domain layer.
- Alliance chat exists automatically for members; there is no alliance announcement board yet.
- No block/mute list (report + admin action only).
- DMs are per-country pair, not per-player identity.
- No push notifications outside the app.

## 5. Next (Stage 5)

- Full security assessment (IDOR matrix, rate-limit bursts, stored-XSS attempts in chat).
- Concurrency/integrity tests (parallel trades, claims, operation decisions).
- Load test at 500 concurrent users against staging; measure p95 and D1 write budget.
- Restore drill on a fresh remote D1 and a written launch checklist.
- Optional: Workers Paid to restore cron + WebSockets.
