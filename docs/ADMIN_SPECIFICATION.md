> **Implementation note (2026-12-07):** admin MFA is now enforced with first-login enrollment, audit is hash-chained, static RBAC permissions exist, and only a small set of config keys is live. Role editor, second-approval workflow, event builder and backup UI remain target features.

# DOMINION CONTROL — ADMIN SPECIFICATION

The administration platform is a first-class product, not a debug page bolted onto the game.
It is independently deployed, independently authenticated, and independently authorized.

---

## 1. Isolation model

| Aspect | Player | Admin |
| --- | --- | --- |
| Hostname | `game.<domain>` | `admin.<domain>` (DNS only, no link from the game) |
| Worker | `dominion-player` | `dominion-admin` |
| Frontend | `apps/player-web` | `apps/admin-web` (separate bundle, no shared routes) |
| Cookie | `__Host-dmn_sid`, Path `/` | `__Host-dmn_admin`, Path `/`, **different signing key** |
| Session store | `sessions` | `admin_sessions` (separate table, 12 h idle / 24 h absolute) |
| DB user | `dominion_app` (game tables) | `dominion_admin` (game read + `admin_*` write, no `DROP`, no arbitrary SQL) |
| Hyperdrive | config `dominion-player` | config `dominion-admin` (own DB user/limits) |
| Auth | e-mail + password + optional TOTP | password + **mandatory TOTP**, re-auth for sensitive ops |
| Rate limit | per user/IP | per admin/IP, aggressive, lockout after 5 failures |
| CSP | app origin + R2 | app origin only, no third-party scripts, `frame-ancestors 'none'` |
| Indexing | allowed | `X-Robots-Tag: noindex`, `robots.txt` deny |

No admin API route exists in the player Worker. No shared cookie. No shared CORS. A player session
is worthless on the admin origin, and vice versa.

Optional defence in depth: put `admin.<domain>` behind **Cloudflare Access** (OTP or SSO) so an
attacker must pass two independent gates before seeing the login form.

---

## 2. Bootstrap (no public admin registration)

1. Operator sets `ADMIN_BOOTSTRAP_TOKEN` (32+ random bytes) as a Worker secret and
   `ADMIN_BOOTSTRAP_EXPIRES_AT`.
2. `/setup` is served only while `admin_users` is empty **and** the token has not expired.
3. Submitting token + e-mail + password + TOTP enrolment creates the first **Super Admin**, marks
   the token consumed (single-use row in `admin_bootstrap`), and writes an audit entry.
4. `/setup` then returns 404 forever. No self-service registration, no invite link that grants a
   role; additional admins are created by a Super Admin and must confirm TOTP on first login.

Password policy: ≥ 14 chars, zxcvbn score ≥ 3, no breach-list hit (k-anonymity API at setup only,
optional), Argon2id. TOTP: RFC 6238, 30 s, SHA-1, 6 digits, ±1 step, replay-protected (last-used
counter per admin).

---

## 3. Roles and permissions

Roles are seeded; permissions are string keys checked in the service layer **and** the UI (UI
hiding is cosmetic only).

| Permission | Super Admin | Game Director | Economy | Military | Diplomacy | Moderator | Support | Analyst | Tech |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| `world.read` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `world.pause` | ✓ | ✓ | – | – | – | – | – | – | ✓ |
| `config.read` | ✓ | ✓ | ✓ | ✓ | ✓ | – | – | ✓ | ✓ |
| `config.write` | ✓ | ✓ | ✓ | ✓ | ✓ | – | – | – | – |
| `config.approve` | ✓ | – | – | – | – | – | – | – | – |
| `users.read` | ✓ | ✓ | – | – | – | ✓ | ✓ | ✓ | – |
| `users.restrict` | ✓ | ✓ | – | – | – | ✓ | – | – | – |
| `users.ban` | ✓ | ✓ | – | – | – | ✓ | – | – | – |
| `users.transfer_country` | ✓ | ✓ | – | – | – | – | – | – | – |
| `economy.write` | ✓ | ✓ | ✓ | – | – | – | – | – | – |
| `economy.adjust` | ✓ | ✓ | – | – | – | – | – | – | – |
| `military.read` | ✓ | ✓ | – | ✓ | – | – | – | ✓ | – |
| `military.write` | ✓ | ✓ | – | ✓ | – | – | – | – | – |
| `military.ops_control` | ✓ | ✓ | – | ✓ | – | – | – | – | – |
| `diplomacy.read` | ✓ | ✓ | – | – | ✓ | ✓ | ✓ | ✓ | – |
| `diplomacy.write` | ✓ | ✓ | – | – | ✓ | – | – | – | – |
| `events.write` | ✓ | ✓ | – | – | ✓ | – | – | – | – |
| `moderation.write` | ✓ | ✓ | – | – | – | ✓ | – | – | – |
| `audit.read` | ✓ | ✓ | – | – | – | – | – | – | ✓ |
| `ops.read` | ✓ | ✓ | ✓ | ✓ | ✓ | – | – | ✓ | ✓ |
| `ops.write` | ✓ | – | – | – | – | – | – | – | ✓ |
| `admins.manage` | ✓ | – | – | – | – | – | – | – | – |

Rules:
- Only Super Admin can grant roles above Analyst and can approve dangerous config.
- An admin can never change their own role, disable their own MFA, or approve their own dangerous
  config change (separation of duties).
- Every permission check runs server-side; the route declares the permission it requires.

---

## 4. Information architecture

```
/admin
├── Overview                 live KPIs, health, recent admin actions
├── World
│   ├── State                clock, pause flags per subsystem, tick lag, active ops
│   ├── Countries            search, filters, detail drawer
│   ├── Regions              control map (list-first), transfers
│   ├── Announcements        publish/edit/expire
│   └── Unowned audit        confirms dormant state, no accidental simulation
├── Players
│   ├── Users                search, history, sessions, restrictions
│   ├── Reports              moderation queue
│   └── Transfers            approved ownership changes
├── Economy
│   ├── Overview             money supply, debt, inflation, trade volume
│   ├── Countries            treasury/ledger drill-down, adjustment (ledger entry only)
│   ├── Market               books, spread, halts, fee config
│   └── Parameters           production/tax/construction/interest config
├── Military
│   ├── Overview             readiness, stockpiles, active operations
│   ├── Operations           timeline, decisions, force composition, force-resolve
│   ├── Battles              replay a tick from stored inputs
│   └── Parameters           costs, upkeep, readiness, logistics
├── Diplomacy
│   ├── Treaties             active/expired/violated, terms, parties
│   ├── Violations           evidence, rulings
│   └── Alliances            membership, treasury, disputes
├── Events
│   ├── Templates            create/edit/preview, fa/en, variables
│   ├── Scheduled            start/end, audience, consequences, publish/cancel
│   └── History              what fired, to whom, rendering snapshot
├── Analytics
│   ├── Activity & retention, countries, economy, war, alliances, performance
├── Configuration
│   ├── Registry             grouped, searchable, diff, effective date
│   ├── Approvals            pending dangerous changes
│   └── History              versions, rollback
├── Operations
│   ├── Database             health, replication/lag, slow queries, connections
│   ├── Jobs                 queue depth, retries, DLQ, replay
│   ├── Backups              last success, size, restore drills
│   └── Reconciliation       nightly variance report, run-now
└── Security
    ├── Admins & roles
    ├── Sessions              revoke
    ├── Login history
    └── Audit log             filter, verify hash chain
```

Desktop-first (1280–1440), usable at 768; it is an operations console, not a mobile game. Still
responsive: tables collapse to definition lists under 900 px.

---

## 5. Module requirements

### A. Overview

- Real numbers only, each with its source and `as of` timestamp; a metric that cannot be computed
  shows `—` and a reason, never `0` or a fake value.
- KPIs: registered users, DAU/WAU, online now (Presence DO aggregate), claimed/unowned countries,
  active wars, active operations, alliances, 24 h market volume, DB latency p95, error rate,
  queue depth, DLQ depth, last settlement, last backup, tick lag.
- "Recent administrative actions" from `admin_audit_logs` (last 20, actor, target, result).

### B. Users

- Search by handle/e-mail/public id/country; filters: status, country, joined range, last seen,
  reports.
- Detail: profile, country ownership history, ledger totals, military history, sessions, security
  events, restrictions, reports filed/against, admin notes.
- Actions: restrict, suspend, ban, unban, revoke sessions, force logout, transfer country (two-admin
  approval), reset MFA (Super Admin only, audited, notifies the user).
- Destructive actions require a typed reason (≥ 20 chars) and show the resulting player impact.

### C. Countries

- Grid/table with flags, owner, GDP, stability, treasury, readiness, region control summary.
- Detail: state, policies, buildings, research, military, treaties, territory, recent events.
- Editable: starting profile (for **unowned** countries only), region fortification level, admin
  hold/release, repair of inconsistent state via named, audited operations (never raw SQL).
- "Restore eligible configuration" resets a **dormant** country to its seeded profile; blocked while
  owned.

### D. Economy

- Parameter groups: production, tax/compliance, construction cost/time, upkeep, debt/interest,
  inflation/FX, market fees and limits, resource caps.
- Per-country adjustment: creates a `financial_ledger` row (`admin_adjustment`) + audit; the UI
  requires reason, amount, direction, and shows before/after and ledger link.
- Market controls: halt a book (reject new orders), cancel stale orders, adjust fee — all audited,
  none can create fake liquidity.
- Guardrails: cannot set tax > 100%, fee > 20%, interest > 5%/day, production multiplier outside
  [0.25, 4.0] without Super Admin + approval.

### E. Military

- Live operations list with phase, elapsed, committed strength (banded), supply state, next tick.
- Inspect decisions taken/queued; **do not** silently substitute a decision. Force-resolve requires
  reason + confirmation and produces the same deterministic result the tick would.
- Battle replay: pick operation → tick → see stored powers, PRNG draw, casualties, control delta.
- Parameters: recruitment cost, upkeep, readiness decay, supply radius, max tick loss, terrain
  multipliers, capitulation thresholds.

### F. Diplomacy & alliances

- Treaty explorer with terms diff, parties, signatures, expiry, violations.
- Ruling a violation: choose outcome (warn, reputation penalty, force-terminate), reason, evidence
  links; recorded permanently.
- Alliance inspection: members, roles, projects, treasury flows, chat reports (moderator only).
- Admin cannot "accept" a treaty on behalf of a player.

### G. World control

- Pause **per subsystem**: `commands`, `production`, `construction`, `research`, `military`,
  `market`, `diplomacy`, `settlement`. Pausing one does not stop the app; the UI shows exactly which
  writes are rejected and why.
- Game clock: view `time_scale_bp`, `epoch_at`, drift; changing speed is a dangerous config with
  preview ("this accelerates 195 countries by X%; next settlement in Y").
- Unowned audit: count, last-touched timestamps, assertion that no resource ledger rows exist for
  them in the last 24 h (a violation is a P1 incident).
- Announcements: banner + news item; scheduled start/end; audience filter.

### H. Event builder

- Template editor: key, category, severity, fa/en text with a **closed variable set**
  (`{country}`, `{region}`, `{amount}`, `{resource}`), preview with sample data, validation that
  every variable exists in the payload schema.
- Scheduling: start/end, audience (world/continent/alliance/country list), consequences
  (config-scoped: e.g., `energy_shock` with magnitude range) validated against an allowlist.
- Publication is a transaction: `world_events` + `scheduled_actions` + audit. Cancellation is
  soft (status) and notifies affected players.
- No free-form HTML; markdown subset only; images from R2 with virus/size checks.

### I. Analytics

- Cohorts (D1/D7/D30), session length, country popularity/abandonment, economy (GDP distribution,
  Gini, money supply, trade volume), war (ops started/finished, region changes, casualties), alliance
  activity, performance (p50/p95/p99 API, error codes), funnel (claim → first build → first trade).
- Every chart states its window and sample size. Export CSV (admin-only, audited).

### J. Database & operations

- Health: connections, threads running, slow query log summary, InnoDB buffer hit, disk, replication
  lag if any.
- Migrations: applied version, pending, checksum drift alert.
- Jobs: pending/retry/dead counts by kind, oldest due, DLQ messages with payload preview (no
  secrets) and "replay" (idempotent).
- Backups: last success, duration, size, destination, restore drill history.
- Reconciliation: run-now button executes the same read-only checks as the nightly job and shows
  variances with links.
- **No arbitrary SQL console.** Named read-only reports only, each with a fixed query and a row cap.

### K. Configuration registry

Each entry: key, fa/en name, description, type (`int|decimal|bool|enum|duration|money|basis_points`),
unit, default, current, min/max/step, category, `dangerous` flag, `affects` list, effective date,
version, last change (who/why), rollback target.

Change flow:
1. Edit → server validates type/range/cross-field rules.
2. Impact preview: recompute 20 sample countries (one per archetype) and show deltas; estimate
   affected rows.
3. If `dangerous`: second admin approves (`configuration_approvals`), otherwise Super Admin can
   self-approve with an explicit confirmation phrase.
4. Apply with `effective_at` (now or next settlement boundary), bump version, emit event, invalidate
   cache.
5. Rollback creates a **new version** restoring the old value; history is never rewritten.

Protected (not in the registry, cannot be overridden): one-world invariant, one-owner-per-country,
unowned dormancy, ledger immutability, admin isolation, session/MFA policy.

### L. Security & moderation

- Admins list: role, MFA age, last login, status; revoke sessions; force MFA re-enrolment.
- Login history with IP hash + coarse geo, failure reasons, lockouts.
- Audit log: filter by admin/target/action/date/result; hash-chain verifier; export signed CSV.
- Reports queue: severity, evidence, reporter, target; actions (warn/mute/suspend/ban), templates,
  appeal note. Every action notifies the affected user with a reason (no admin identity).

---

## 6. Admin API surface (selected)

```
GET  /api/admin/session                 who am I + permissions
POST /api/admin/auth/login              password + TOTP, rate-limited
POST /api/admin/auth/reauth             fresh TOTP for sensitive ops (5 min window)
GET  /api/admin/overview
GET  /api/admin/users?query=&status=&cursor=
GET  /api/admin/users/:publicId
POST /api/admin/users/:publicId/restriction      {kind, reason, endsAt}
POST  /api/admin/users/:publicId/sessions/revoke
POST /api/admin/countries/:id/profile            {profile, reason}
POST  /api/admin/countries/:id/adjust-balance    {amount, direction, reason}  → ledger row
GET  /api/admin/config?category=
PATCH /api/admin/config/:key                     {value, reason, effectiveAt}
POST /api/admin/config/:key/approve              {approvalId}
GET  /api/admin/ops                              operations, jobs, queues, backups
POST /api/admin/ops/jobs/:id/replay
POST /api/admin/world/pause                      {subsystems[], reason}
POST /api/admin/events                           create/schedule
GET  /api/admin/audit?cursor=&filters
```

All mutations: `Idempotency-Key` required, `reason` required, re-auth window checked, permission
checked, audit row written in the same transaction as the change (or the change is rolled back).

---

## 7. Audit guarantees

Every administrative mutation records: admin id, timestamp, action, target, previous value, new value,
reason, request id, result, `prev_hash`/`row_hash`. Financial changes additionally create a ledger
entry; role changes additionally revoke the affected admin's sessions; bans additionally close the
player's sockets.

Verification job (nightly + on demand):
- recompute hash chain for the last 90 days;
- compare `financial_ledger` sums per country against `treasuries.balance`;
- compare active `country_ownership` against `countries.owner_id`;
- compare `regional_control` totals against `country_regions` ownership;
- flag any `admin_adjustment` without a matching audit row (must be zero).

A mismatch pages the Technical Administrator and freezes the affected subsystem (not the whole game)
until resolved.

---

## 8. Acceptance criteria for the admin platform

1. `/admin` is unreachable from the player app (no link, no shared cookie, separate origin).
2. A stolen player session cannot call a single admin endpoint (403 + audit entry).
3. A Moderator cannot change economy config; the API rejects it even with a forged body.
4. Dangerous config requires a second admin; self-approval is impossible.
5. Every mutation in the UI produces exactly one audit row and one idempotent result.
6. Killing the admin Worker does not affect gameplay (independent deploy verified).
7. The overview shows real telemetry; with the DB stopped it shows `degraded`, not stale fake data.
8. No screen offers free-form SQL; the only data exports are fixed, bounded reports.
9. Audit hash-chain verification passes after 1,000 seeded actions.
10. Admin sessions expire and can be revoked; MFA replay is rejected.
