> **Implementation note (2026-12-07):** the shipped deployment is Cloudflare D1 + Workers, with no MySQL/Hyperdrive/Queues/Durable Objects/WebSocket yet. The VPS adapter (`apps/node-server`) does not exist. An optional cPanel edge serves the static UI and reverse-proxies `/api/*` to the same Worker (`docs/CPANEL_DEPLOYMENT.md`); it adds no server-side game logic. This document describes the target architecture; see `FREE_TIER_ARCHITECTURE.md` for the shipped one.

# ARCHITECTURE — WORLD WAR III: DOMINION

## 1. Goals and constraints

| Goal | Consequence |
| --- | --- |
| Same business rules on Cloudflare Workers and a conventional VPS | Domain and services have no runtime imports; adapters are thin. |
| MySQL is the only source of truth | No authoritative state in Durable Objects, KV, R2, localStorage or React. |
| Server-authoritative real-time | Every mutation is a validated command inside a transaction. |
| Single world, 195 countries, thousands of users | Bounded queries, lazy accrual, scheduled batches, no per-country loops in a request. |
| Admin is independently deployable and independently secured | Separate app, worker, cookie, session table, DB user, hostname. |
| Operable by one person | One database, one migration stream, two Workers, one deploy script per app, runbooks. |

## 2. Repository layout

```
dominion/
├── apps/
│   ├── player-web/        React 19 + Vite SPA (RTL-first)
│   ├── admin-web/         React 19 + Vite SPA (separate origin)
│   ├── player-worker/     Hono + assets + Hyperdrive + Queues + Channels DO
│   ├── admin-worker/      Hono + assets + separate auth/Hyperdrive binding
│   └── node-server/       Fastify + mysql2 + ws (VPS parity)
├── packages/
│   ├── shared/            ids, money, time, result, errors, logging interface
│   ├── game-domain/       pure rules (no I/O, no Date.now(), no env)
│   ├── application-services/  use cases + port interfaces + unit-of-work
│   ├── contracts/         zod schemas for every command/query/DTO
│   ├── database/          Drizzle schema, SQL migrations, repository impls
│   ├── game-config/       config registry, defaults, validation, impact preview
│   ├── realtime/          envelope protocol, client, server helpers
│   ├── geography/         country + region datasets and importers
│   └── design-system/     tokens, primitives, RTL utilities, charts
├── infrastructure/
│   ├── cloudflare/        wrangler configs, DO migrations, queue setup
│   ├── mysql/             docker-compose (dev), init SQL, backup scripts
│   └── deployment/        CI templates, release checklist, runbooks
├── tests/                 unit, integration, contract, e2e, load, security
└── docs/
```

### 2.1 Dependency rules (enforced by ESLint `import/no-restricted-paths` + a CI graph check)

```
shared  ←  game-domain  ←  application-services  ←  database
                    ↑                    ↑
              game-config          contracts
                    ↑                    ↑
                 apps/*  ←  design-system, realtime, geography
```

- `game-domain` may import only `shared` (and other `game-domain` files).
- `game-domain` **must not** import `mysql2`, `drizzle-orm`, `hono`, `fastify`, `cloudflare:*`,
  `node:*`, or read `process.env` / `Date.now()` / `Math.random()`.
- Time, IDs and randomness arrive as injected ports (`Clock`, `IdGenerator`, `Prng`).
- `application-services` depends on repository **interfaces** declared in its own `ports/` folder.
- `database` implements those ports. Workers/Fastify compose the graph.

This is the VPS-migration guarantee: swapping `@dominion/database`'s connection factory and the HTTP
adapter is the whole migration.

## 3. Runtime topology (production)

```
            game.example.com                     admin.example.com
                   │                                     │
        ┌──────────▼──────────┐               ┌──────────▼──────────┐
        │ player-web (assets) │               │ admin-web (assets)  │
        │ player-worker       │               │ admin-worker        │
        │  Hono /api/*        │               │  Hono /api/*        │
        │  /ws → Channels DO  │               │  no public signup   │
        └───┬────────┬────────┘               └──────────┬──────────┘
            │        │                                   │
   Hyperdrive│        │Queues                    Hyperdrive (admin user)
            │        │                                   │
        ┌───▼────────▼───────────────────────────────────▼───┐
        │                  MySQL 8.4 (authoritative)          │
        │   game schema tables + admin_* tables + outbox      │
        └────────────────────────────────────────────────────┘
            ▲                    ▲
            │ 1-min cron         │ 00:00 UTC cron
        sweep (scheduled_actions)  daily settlement
```

- **No Cloudflare D1** for game state. D1 is used by other apps only.
- **No KV** for game state.
- **R2** for media, exports, encrypted logical backups.
- **Durable Objects** only for socket fan-out and rate-limit buckets.

### 3.1 Durable Object design

| Namespace | Instance key | Holds | Persistence |
| --- | --- | --- | --- |
| `ChannelDO` | `world`, `country:<id>`, `alliance:<id>`, `dm:<lo>:<hi>` | hibernatable sockets, per-socket attachment `{userId, countryId, lastSeq}` | attachments only (≤16 KB); no game state |
| `PresenceDO` | `presence:<continent>` | coarse online set with TTL | in-memory + alarm cleanup |
| `RateLimitDO` | `rl:<scope>:<hash>` | token bucket state | DO storage (small, per-key) |

Rules: validate the WebSocket upgrade in the Worker (auth + origin) before touching the DO; batch
outbound updates every 100 ms per channel; never create one DO for the whole world; never store
treasury, ownership, treaties or battle state in a DO.

## 4. Request lifecycle (authoritative command)

```
POST /api/v1/commands/build
 1. verify session cookie → session row (hash lookup) → user
 2. resolve ownership (cached per request) → country
 3. zod parse + strict unknown-key rejection
 4. Idempotency: INSERT idempotency_records(key, user_id, endpoint, request_hash)
    → duplicate key ⇒ return stored response (same status/body)
 5. UnitOfWork.begin(REPEATABLE READ→READ COMMITTED)
      SELECT ... FROM countries WHERE id=? FOR UPDATE
      SELECT ... FROM resource_balances WHERE country_id=? FOR UPDATE
      domain.validate(...)  → domain.apply(...) (pure, returns delta set)
      persist balances + ledger rows + building order + scheduled_action
      append game_events + outbox_events (same tx)
    COMMIT
 6. ctx.waitUntil(dispatcher.publish(outbox ids))
 7. return 201 with authoritative read model
```

Guarantees:

- A committed command has exactly one ledger effect, one event and one outbox row.
- A retried command returns the original result, not a second build.
- A failed validation writes nothing.

### 4.1 Concurrency strategy

| Contention point | Mechanism |
| --- | --- |
| Country claim | `UPDATE ... WHERE owner_id IS NULL` + `UNIQUE(countries.owner_id)` + history insert |
| Treasury / resources | row lock on `treasuries` / `resource_balances` inside the command tx |
| Market matching | row lock on the `market_books` row for that resource (single writer per book) |
| Construction/research duplicates | partial unique index on active orders per `(country, family, region)` |
| Battle commitment | lock `military_units` rows; `operation_forces` unique `(operation_id, unit_id)` |
| Treaty acceptance | `SELECT ... FOR UPDATE` on the offer; conditional `UPDATE ... WHERE status='pending'` |
| Config changes | optimistic `version` check; two-admin approval for dangerous keys |
| Duplicate HTTP | idempotency table + unique key |
| Deadlocks | retry the whole tx up to 3× with jitter; log `deadlock_retries` metric |

Isolation: `READ COMMITTED` for command transactions (predictable locking, no gap-lock surprises);
`REPEATABLE READ` only for multi-statement reporting reads.

## 5. Time, scheduling and the sweep

- `Clock` port returns `nowUtcMs`. Persisted as `DATETIME(3)` UTC.
- Each owned country has `last_settled_at`. Reads compute `elapsed = min(now - last_settled_at, 72h)`
  and return a **projected** view without writing (cheap, used by dashboards).
- The 60 s sweep:
  1. `SELECT id FROM scheduled_actions WHERE status='pending' AND due_at <= now ORDER BY due_at LIMIT 200 FOR UPDATE SKIP LOCKED`
  2. dispatch by `kind` (construction, research, treaty_expiry, operation_tick, market_expiry,
     budget_day, notification_digest).
  3. each handler is idempotent; failures set `status='retry'`, `attempts+1`, exponential backoff.
  4. after 8 attempts → `dead` + admin alert.
- Battle ticks: `operation_tick` actions scheduled at `next_tick_at`; catch-up replays at most 24
  ticks and records `replayed_ticks`.
- Daily settlement: unique `(country_id, settlement_date)` guarantees one payment even under retry.

No `setInterval` loops, no per-country timers, no long-lived in-memory state.

## 6. Transactional outbox and queues

```
BEGIN
  ... state change ...
  INSERT game_events(...)
  INSERT outbox_events(id, topic, payload_json, created_at, published_at NULL)
COMMIT
→ dispatcher: SELECT unpublished LIMIT 100 FOR UPDATE SKIP LOCKED
→ queue.sendBatch() (idempotency key = outbox id)
→ mark published_at (retry-safe: consumer dedupes on outbox id)
```

Consumers (all idempotent, keyed by `outbox_id`):

| Queue | Consumer | Effect |
| --- | --- | --- |
| `dominion-events` | fan-out | write `notifications` rows, update read models, push to Channel DO |
| `dominion-media` | image/report jobs | generate battle report image, upload to R2 |
| `dominion-dlq` | dead letters | admin inspection + replay tool |

Queues are at-least-once. `processed_messages(message_id PRIMARY KEY)` makes duplicates harmless.
If Queues are unavailable (staging/free quotas), the dispatcher falls back to an inline
`waitUntil` fan-out — the same handler code, no behavioural change.

## 7. Realtime protocol

Envelope (JSON, batched every 100 ms):

```jsonc
{ "v": 1, "ch": "country:42", "seq": 918273, "ts": 1765000000000,
  "msgs": [ { "t": "economy.delta", "d": {...} }, { "t": "alert.new", "d": {...} } ] }
```

- `seq` is per channel, monotonically increasing (from `channel_sequences` in MySQL, not from the DO).
- On reconnect the client sends `lastSeq`; if the gap is unknown the client refetches the REST view.
- The DO never mutates game state; it only forwards envelopes produced by the worker after commit.
- Origin check on upgrade (`Origin` must be the game origin), session cookie required, per-user
  connection cap (config), heartbeat via protocol ping/pong.

## 8. Configuration system

- Single registry (`packages/game-config`) with typed definitions:

```ts
defineConfig({
  key: "economy.energy.efficiency_exponent",
  type: "decimal", default: 0.8, min: 0.3, max: 1.5, precision: 3,
  category: "economy", dangerous: false,
  descriptionFa: "توان کاهش بازده صنعت هنگام کمبود انرژی",
  affects: ["production", "construction"],
})
```

- Runtime reads a cached snapshot (`game_configuration` + `configuration_versions`) with a 30 s TTL,
  invalidated by an outbox event.
- Every change: previous value, new value, actor, reason, version, `effective_at`, approval id.
- Protected invariants (`security.*`, `world.singleton`, ownership rules) are **not** in the registry
  and cannot be changed from the panel.

## 9. Error model

- Domain returns `Result<T, DomainError>` with a stable `code` (e.g. `INSUFFICIENT_STEEL`,
  `COUNTRY_ALREADY_CLAIMED`, `TREATY_NOT_PENDING`). HTTP layer maps code → status + Persian message.
- Never leak SQL, stack traces or internal IDs to clients. Request id is returned for support.
- Expected failures are not logged as errors; they are counted per code.
- All logs are structured JSON: `{ ts, level, requestId, userId?, countryId?, route, code, ms }`.
  Never log tokens, cookies, passwords, e-mail bodies or full request bodies containing credentials.

## 10. Security architecture (summary — details in SECURITY_PLAN.md)

- Opaque session IDs (32 random bytes, base64url) stored as SHA-256 in `sessions`; cookie
  `__Host-dmn_sid` (Secure, HttpOnly, SameSite=Lax, Path=/), 30-day rolling with absolute cap 90 d.
- Argon2id (WASM) with per-user salt, tuned to ~40–60 ms CPU on Workers Paid; rehash on login.
- CSRF: SameSite + double-submit token on state-changing requests + strict `Origin` check.
- Authorization: every command resolves `country_id` from the session, never from the body.
- Rate limits: per IP (edge), per session (DO token bucket), per action (DB cooldown).
- Admin: separate cookie (`__Host-dmn_admin`), TOTP MFA mandatory, re-auth for sensitive ops,
  append-only audit with hash chaining.

## 11. Observability

| Signal | Implementation |
| --- | --- |
| Request metrics | `waitUntil` → Analytics Engine dataset (route, status, ms, country) |
| Errors | `console.error` JSON + optional Sentry-compatible DSN via `fetch` |
| DB health | Hyperdrive connection errors, slow query counter (>250 ms), deadlock counter |
| Queue health | consumer success/fail/retry counts, DLQ depth |
| Realtime | DO connection count, message rate, dropped batches |
| Game | operations active, settlements executed, reconciliation variance |
| Admin | `admin_audit_logs` + login history |

`/healthz` (liveness: process up), `/readyz` (DB `SELECT 1` through Hyperdrive, config loaded),
`/metrics` (admin-only JSON summary). No secret in any of them.

## 12. Build and deploy pipeline

- pnpm workspaces, Turborepo optional (only if build times justify it), TypeScript strict,
  `tsc --noEmit` in CI, ESLint 9 flat config, Prettier, Vitest, Playwright.
- `wrangler deploy --dry-run` in CI to catch binding/size errors without touching production.
- Two independent deploy jobs: `deploy-player`, `deploy-admin`. Admin deploys require a second
  confirmation environment (GitHub Environment with required reviewer).
- Migrations are **not** part of Worker deploy: a separate job runs `migrate` against the direct
  MySQL DSN with an advisory lock (`GET_LOCK('dominion_migrations')`).
- Rollback: `wrangler rollback` for code; migrations are forward-only with documented down scripts
  for the last release only.

## 13. VPS parity (why this is not a rewrite)

| Concern | Cloudflare | VPS |
| --- | --- | --- |
| HTTP | Hono on Workers | Fastify (same route table generated from `contracts`) |
| DB | Hyperdrive + `mysql2/promise` `createConnection` | `mysql2/promise` pool |
| Assets | Workers Static Assets | `@fastify/static` + CDN optional |
| Realtime | Durable Object + Hibernation API | `ws` gateway + Redis pub/sub *only if* >1 node |
| Jobs | Cron + Queues | node-cron/worker process + MySQL job table |
| Secrets | `wrangler secret` / Worker Secrets | `.env` (600) or systemd `EnvironmentFile` |
| Sessions | same table, same cookie | same |

The domain/services/contracts/database packages are byte-identical. Only `apps/node-server` and the
connection factory differ.

## 14. Architectural decisions (ADR index)

| ADR | Decision | Status |
| --- | --- | --- |
| ADR-01 | MySQL + Drizzle + hand-written SQL for locking/ledgers | accepted |
| ADR-02 | Pure domain, injected clock/ids/prng | accepted |
| ADR-03 | Lazy accrual + 60 s sweep, no per-country timers | accepted |
| ADR-04 | Transactional outbox for every event | accepted |
| ADR-05 | One DO per logical channel, no game state in DO | accepted |
| ADR-06 | Separate admin Worker + separate session + separate DB user | accepted |
| ADR-07 | Idempotency table for every mutating endpoint | accepted |
| ADR-08 | Money as centi-IRU BIGINT; no floats | accepted |
| ADR-09 | Battle as deterministic phased simulation | accepted |
| ADR-10 | Config registry with versions and impact preview | accepted |
| ADR-11 | R2 only for media/backups, never state | accepted |
| ADR-12 | No Redis until measured need | accepted |
