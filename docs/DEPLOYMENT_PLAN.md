# DEPLOYMENT PLAN — WORLD WAR III: DOMINION

Two independent applications, one MySQL, one domain. Cloudflare first, VPS-ready by construction.

---

## 1. Environments

| Env | Player | Admin | Database | Purpose |
| --- | --- | --- | --- | --- |
| `local` | `http://localhost:5173` (Vite) + `wrangler dev` | `http://localhost:5174` | local MySQL 8.4 `127.0.0.1:3307` | development, unit/integration tests |
| `staging` | `dominion-player-staging.<subdomain>.workers.dev` | `dominion-admin-staging.<subdomain>.workers.dev` | managed MySQL (staging schema) | migrations rehearsal, e2e, load tests |
| `production` | `https://game.<domain>` | `https://admin.<domain>` | managed MySQL (prod schema) | live world |

Staging and production share **code**, never data, and never share credentials. Staging is not a
second public world: it is access-gated (Cloudflare Access or a secret header) and wiped on demand.

---

## 2. Cloudflare resources (names fixed now to avoid drift)

| Resource | Name | Notes |
| --- | --- | --- |
| Worker (player) | `dominion-player` | Hono API + static assets |
| Worker (admin) | `dominion-admin` | separate, separate secrets |
| Hyperdrive (player) | `dominion-player-db` | `mysql://` DSN, TLS `REQUIRED` |
| Hyperdrive (admin) | `dominion-admin-db` | narrower DB user |
| Queue | `dominion-events` | outbox fan-out, consumer batch 50, retries 5 |
| Queue | `dominion-media` | image/report generation |
| DLQ | `dominion-events-dlq` | max retries exceeded |
| DO namespace | `dominion-channels` | `ChannelDO` (SQLite-backed, hibernation) |
| DO namespace | `dominion-presence` | `PresenceDO` |
| DO namespace | `dominion-ratelimit` | `RateLimitDO` |
| R2 bucket | `dominion-media` | art, exports, encrypted backups (`dominion-backups` separate) |
| R2 bucket | `dominion-backups` | private, versioned, 30-day lifecycle |
| Cron (player) | `* * * * *` | sweep |
| Cron (player) | `0 0 * * *` | daily settlement |
| Analytics Engine | `dominion_metrics` | request/job/game metrics |

Existing account resources (9 Workers, 5 D1 DBs, 2 DO namespaces) are **not touched**. New names are
prefixed `dominion-`.

---

## 3. Wrangler configuration (shape, no secrets)

`apps/player-worker/wrangler.jsonc`:

```jsonc
{
  "$schema": "./node_modules/wrangler/config-schema.json",
  "name": "dominion-player",
  "main": "src/index.ts",
  "compatibility_date": "2026-12-05",
  "compatibility_flags": ["nodejs_compat"],
  "assets": {
    "directory": "../player-web/dist",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*", "/ws"]
  },
  "hyperdrive": [{ "binding": "HYPERDRIVE", "id": "<HYPERDRIVE_ID>" }],
  "durable_objects": { "bindings": [
    { "name": "CHANNELS", "class_name": "ChannelDO" },
    { "name": "PRESENCE", "class_name": "PresenceDO" },
    { "name": "RATE_LIMIT", "class_name": "RateLimitDO" }
  ]},
  "migrations": [
    { "tag": "v1", "new_sqlite_classes": ["ChannelDO", "PresenceDO", "RateLimitDO"] }
  ],
  "queues": {
    "producers": [{ "binding": "EVENTS", "queue": "dominion-events" }],
    "consumers": [{ "queue": "dominion-events", "max_batch_size": 50, "max_retries": 5,
                    "dead_letter_queue": "dominion-events-dlq" }]
  },
  "triggers": { "crons": ["* * * * *", "0 0 * * *"] },
  "observability": { "enabled": true },
  "limits": { "cpu_ms": 30000 }
}
```

Admin config is identical in shape with its own `name`, no queues, no cron, its own Hyperdrive id,
and `assets.directory = ../admin-web/dist`.

**Rule:** `compatibility_date` is pinned and bumped deliberately with a changelog note. No
`@latest` wrangler in CI; the version is locked in `package.json`.

---

## 4. Provisioning sequence (first deploy)

1. **Rotate** the exposed token; create `deploy-production` and `diagnostics-readonly` tokens
   (SECURITY_PLAN §2). Put them in the CI environment, never on disk in the repo.
2. **Database**: create MySQL 8.4, a database `dominion`, users `dominion_app` and `dominion_admin`
   with the grants in §5. Require TLS on the server.
3. **Hyperdrive** (one per app, from a machine with the DSN in an env var):
   ```bash
   export HYPERDRIVE_DSN='mysql://...'        # imported from the secret store, not typed in shell history
   wrangler hyperdrive create dominion-player-db --connection-string "$HYPERDRIVE_DSN"
   wrangler hyperdrive create dominion-admin-db  --connection-string "$ADMIN_DSN"
   ```
   Record the returned IDs in the wrangler config (IDs are not secrets).
4. **R2**: enable R2 in the dashboard, create `dominion-media` and `dominion-backups`, private,
   versioning on, lifecycle on backups, CORS only for `game.<domain>`.
5. **Queues + DLQ**: create all three queues before deploying the producer.
6. **Secrets**: `wrangler secret put SESSION_PEPPER` etc. (names in SECURITY_PLAN §9) for both
   Workers.
7. **Migrations** (never from a Worker):
   ```bash
   pnpm --filter @dominion/database migrate -- --url "$MIGRATION_DATABASE_URL"
   pnpm --filter @dominion/database seed   -- --url "$MIGRATION_DATABASE_URL"
   ```
   The runner takes `GET_LOCK('dominion_migrations', 30)`, applies pending files in order, records
   checksums, and refuses to run if a previously applied file changed.
8. **Deploy** player and admin workers; run `wrangler deploy --dry-run` first in CI.
9. **DNS**: `game` → `dominion-player`, `admin` → `dominion-admin` (custom domains). Wait for certs.
10. **Bootstrap admin**: set `ADMIN_BOOTSTRAP_TOKEN`, open `/setup` once, enrol TOTP, delete the
    secret, verify `/setup` now 404s.
11. **Smoke**: `/healthz`, `/readyz`, signup, claim a country in staging, place a market order,
    trigger a sweep manually, verify one ledger row and one outbox row.

---

## 5. Database users and grants

```sql
CREATE USER 'dominion_app'@'%'  IDENTIFIED BY '<generated>' REQUIRE SSL;
GRANT SELECT, INSERT, UPDATE, DELETE ON dominion.* TO 'dominion_app'@'%';
-- no DDL, no DROP, no GRANT, no FILE

CREATE USER 'dominion_admin'@'%' IDENTIFIED BY '<generated>' REQUIRE SSL;
GRANT SELECT ON dominion.* TO 'dominion_admin'@'%';
GRANT INSERT, UPDATE ON dominion.admin_* TO 'dominion_admin'@'%';
GRANT INSERT ON dominion.financial_ledger TO 'dominion_admin'@'%';  -- adjustments only
-- no DELETE on audit, no arbitrary DDL

CREATE USER 'dominion_migrator'@'%' IDENTIFIED BY '<generated>' REQUIRE SSL;
GRANT ALL ON dominion.* TO 'dominion_migrator'@'%';   -- CI only, rotated per release
```

`dominion_app` cannot read `admin_*` tables. `dominion_admin` cannot write game ledgers except the
adjustment insert. The migrator credential is used only by the migration job and rotated after each
release window.

---

## 6. CI/CD

```
PR        → typecheck, lint, unit, contract, integration (MySQL service), build, dry-run deploy
main      → build artifacts → staging migrate → deploy staging → smoke → e2e
release/* → production migrate (backup first) → deploy player → smoke → deploy admin (manual gate)
          → verify → tag
```

- GitHub Actions (or equivalent) with environments `staging` and `production` (required reviewers
  on production, especially admin).
- No secrets in logs: `set +x` around deploy, `::add-mask::`, and no echoing of wrangler output that
  could contain account details.
- Artifacts: frontend bundles with hashed assets; worker bundles; migration manifest; SBOM.
- Every deploy writes a `deployments` row (version, commit, actor, time, result) and posts to the
  ops channel.

---

## 7. Rollback

| Failure | Action |
| --- | --- |
| Bad frontend/worker bundle | `wrangler rollback` to the previous version (kept 100 versions / 30 days) |
| Bad migration | forward-only: apply a corrective migration; never edit an applied file. Restore from the pre-migration snapshot only if data is corrupt, and replay the ledger |
| Bad config value | rollback via `configuration_versions` (new version, no history rewrite) |
| DB outage | workers return 503 with a maintenance page; game clock pauses writes; clients resync on recovery |
| DO/Queue outage | realtime degrades to polling; outbox accumulates and drains later (idempotent) |

A rollback is not "done" until `/readyz` is green, the economy reconciliation passes, and the sweep
has caught up with a logged `replayed_ticks`.

---

## 8. Observability and alerting

- Structured logs (`requestId`, `route`, `status`, `ms`, `code`) shipped to the Workers observability
  pipeline; retention per plan.
- Analytics Engine datasets for request latency, command outcomes, market fills, job results.
- Alerts (e-mail/webhook): error rate > 2% for 5 min, p95 > 800 ms for 10 min, DLQ > 0, sweep lag
  > 3 min, settlement missed, reconciliation variance > 0, backup failed, Hyperdrive connection
  errors, DO disconnect spike.
- Admin **Operations** page reads the same telemetry; no fabricated numbers.

---

## 9. VPS parity deployment (migration target)

```
/etc/dominion/
  player.env       (600, systemd EnvironmentFile)
  admin.env
  db.env           (migrator only)
docker-compose.yml: mysql:8.4, node-server (player+admin routers), caddy/nginx, backup sidecar
```

- `apps/node-server` mounts both route tables (player/admin) on separate ports/domains, Fastify +
  `ws` gateway, same `packages/*`.
- Realtime: single node → in-process hub; multi-node → Redis pub/sub (only then).
- Jobs: `scheduler` process using the same `scheduled_actions` table with `SKIP LOCKED`; queues
  replaced by the DB outbox dispatcher (port already exists).
- Sessions/cookies unchanged; `__Host-` still works behind TLS.
- Migration checklist: freeze writes → final dump → restore on VPS → verify checksums → DNS switch →
  run reconciliation → unfreeze. Rollback: DNS back + replay outbox.
- The Cloudflare-specific code is confined to `apps/*-worker` and `infrastructure/cloudflare/`.

---

## 10. Backup, restore, and runbooks

- **Backup**: nightly 02:00 UTC, `mysqldump --single-transaction`, gzip, encrypt, upload to
  `dominion-backups`, record row counts + SHA-256 in `backup_records`.
- **Restore drill** (weekly): restore to `dominion_restore_<date>`, run `reconcile --strict`, compare
  ledger sums and a sampled dashboard, then drop the scratch schema. A backup is only "valid" after a
  successful drill.
- **Runbooks**: deploy, rollback, DB failover, queue drain/replay, world pause, compromised admin,
  compromised player account, backup restore, incident comms. Each is ≤ 1 page, tested in Stage 5.
- **On-call**: single operator; alerts route to e-mail + Telegram; P0 has a printed checklist.

---

## 11. Cost model (must be approved before any charge)

| Item | Free tier | Realistic production | Approval |
| --- | --- | --- | --- |
| Workers Paid | — | ~$5/mo base + usage | **required** |
| Hyperdrive | 100k queries/day | included with Paid | — |
| Queues | 10k ops/day (24 h retention) | included 1M ops/mo, then $0.40/M | within Paid |
| Durable Objects | limited | usage-based (hibernation keeps it low) | within Paid |
| R2 | 10 GB, 1M class A/B | cents at our volume | **enable R2** |
| MySQL | none | provider-dependent (free tier may exist) | **required** |
| Domain | none | ~$10–15/yr | **required** |
| Transactional e-mail | none | free tier (100–3k/mo) then paid | decision |

No paid resource is created until the owner approves D1–D6 in `DISCOVERY_REPORT.md §12`.

---

## 12. Go-live checklist

- [ ] owner approvals (D1–D6) recorded
- [ ] credentials rotated; scoped tokens only
- [ ] domain + TLS + HSTS verified
- [ ] `admin.<domain>` unreachable from player origin; `/setup` returns 404
- [ ] migrations applied; seeds idempotent; reconciliation zero variance
- [ ] backup taken, restore drill passed
- [ ] load test at target concurrency with recorded results
- [ ] security gates green (no open high/critical)
- [ ] mobile visual QA screenshots archived; Lighthouse thresholds met
- [ ] legal pages, attribution (geoBoundaries CC-BY), data-source licences in-app
- [ ] runbooks printed; incident contacts set
- [ ] kill switch (`world.pause`) tested
- [ ] rollback rehearsed on staging
