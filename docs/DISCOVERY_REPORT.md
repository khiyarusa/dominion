# DISCOVERY REPORT — WORLD WAR III: DOMINION

Status: **read-only discovery completed**. No deployment, no mutation, no resource created.
Date: 2026-12-05 (UTC). Workspace: `/home/amin/opencode project`.
All credential values are redacted in this document. Nothing here may be copied into a commit, a
screenshot, or a public artifact.

---

## 1. Executive summary

The workspace contains **no existing DOMINION repository**. It contains a dozen unrelated or
adjacent projects, two of which are directly relevant prior art:

| Path / repo | Relevance |
| --- | --- |
| `fat-war/` (local, repo `khiyarusa/fat-war`, decommissioned) | Same genre, same invariants (one persistent world, 195 countries, one owner per country, unowned = frozen, no NPCs). ~10.7k LOC TypeScript + MySQL. Domain rules are proven; transport is Telegram. |
| repo `khiyarusa/world-war-iii` (private, not cloned locally) | Earlier WW3 Telegram product: 195-country catalog, atomic claim, trade escrow, conquest, admin panel. Not browser/Cloudflare. |

Neither is a browser game and neither satisfies this specification. The recommended path is a
**fresh monorepo** that ports *rules and schema lessons*, not code, from those products.

The Cloudflare account is real and reachable, but it is **not ready for this product**:

- 9 existing Workers, 5 D1 databases, 2 Durable Object namespaces, **0 Hyperdrive configs, 0 Queues,
  0 zones (no domain), 0 Pages projects, R2 not enabled**.
- The supplied API token authenticates account-scoped endpoints but **fails `/user/tokens/verify`**
  (HTTP 401, code 1000). It therefore cannot be scope-audited and may not cover the writes we need.
- **There is no MySQL server reachable from Cloudflare.** The only MySQL is a local 8.4.7 instance on
  `127.0.0.1:3307`. Hyperdrive cannot reach it. This is the single hardest blocker.
- R2 returns **403 "Please enable R2 through the Cloudflare Dashboard"**, so the supplied S3 keys are
  currently unusable.

Four owner decisions are required before Stage 1 can be considered "unblocked" (Section 12).

---

## 2. What was inspected

### 2.1 Workspace

- Root is **not a git repository**; it is a container folder of independent projects. Existing
  projects were only read, never modified: `AI-UNIVERSE`, `LIMINAL`, `Study OS`, `catcher`,
  `catcher-update`, `catcherbot-typescript-mysql`, `fat-war`, `lablab`, `microverse-lab`,
  `solaris-dominion`, `squad commander`, `task-postcard`, `velora`, `world-simulator`.
- `README.md` (Persian) defines the workspace rules: only write inside this folder; never touch
  `/opt/marzban`, `/opt/catcher`, `/opt/trading-sim`, their containers, or shared nginx/xray
  services. This plan obeys that.
- Disk 36 GB free, 2 vCPU, ~1.9 GB RAM, swap heavily used. Adequate for development and a local
  MySQL, **not** for credible 500–5,000-user load tests.

### 2.2 Toolchain actually available

| Tool | State |
| --- | --- |
| Node.js | **v22.23.5** at `~/.local/opt/node-v22.23.5-linux-x64/bin/node` (not on PATH; must be exported) |
| npm | 10.9.9 (works once the Node bin dir is on PATH) |
| pnpm / corepack | corepack 0.36.0 present; pnpm **not yet enabled** (Stage 1 setup step) |
| Wrangler | **not installed** (will be pinned as a devDependency, never `@latest` in CI) |
| MySQL | **8.4.7** at `.tools/mysql/bin/mysql`, running on `127.0.0.1:3307`, socket `/tmp/opencode/mysql.sock`, `root` without password (dev only) |
| MariaDB | separate instance on `127.0.0.1:3306` owned by `solaris-dominion` — **do not touch** |
| Git | 2.34.1, configured, no global repo here |
| GitHub CLI | 2.106.0 at `~/.local/bin/gh`, authenticated as `khiyarusa` with `repo` scope |
| Playwright | Python 1.5x + Chromium 1255 cached; the bundled driver is broken (`libatomic.so.1`), but a local `browser-libs` sysroot in `/tmp/opencode` lets Chromium run. Browser QA is feasible; the harness will be set up in Stage 1. |
| Docker | **not installed** |
| `jq` | not installed (scripts will use Node instead) |
| Image generation | `experimental_image_generate` tool is available (used only when art is commissioned in Stage 1) |

### 2.3 Skills, MCP, automation

- Installed skill: **`hallmark`** (design skill for new pages). It is directly applicable to the
  player and admin design system and will be used in Stage 1.
- Skills `opencode` and `report` are harness utilities, not game-development skills.
- **No MCP servers are configured** (`~/.config/opencode/opencode.json` has no `mcp` block). No
  Blender MCP, no browser MCP, no asset pipeline MCP. None will be claimed.
- `awesome-gamedev-agent-skills` was not installed locally; Stage 1 will vendor only the specific
  checklists that prove useful (design review, balancing, multiplayer) into `docs/`, with links and
  licence notes. No tool will be reported as "used" unless it was actually executed.

### 2.4 Git / delivery state

- No repository exists for this product. `main` is the owner's convention on GitHub.
- Existing repos must not be overwritten. The two WW3-adjacent repos are private and unrelated to
  this browser build.
- Recommendation: create `khiyarusa/dominion` (private) only after approval, initialize on `main`,
  commit the documents first, then stage by stage. Never force-push.

---

## 3. Cloudflare account — verified facts (read-only)

Probe method: official API `GET` requests with a bearer token read from an environment file with
mode `600` under `/tmp/opencode`. **No token was printed, and none appears in any command argument
visible in this report.** No `POST`/`PUT`/`DELETE` was issued.

| Endpoint | Result |
| --- | --- |
| `GET /user/tokens/verify` | **401**, code 1000 `Invalid API Token` |
| `GET /accounts` | 200, exactly 1 account (id redacted, owner's account) |
| `GET /zones` | 200, **0 zones** → no domain on this account |
| `GET /memberships` | 400, code 9106 (token is not a user token / lacks user scope) |
| `GET /accounts/:id/subscriptions` | 200, **0 subscriptions** → no paid Workers subscription visible |
| `GET /accounts/:id/r2/buckets` | **403**, code 10042 `Please enable R2 through the Cloudflare Dashboard` |
| `GET /accounts/:id/workers/scripts` | 200, **9 Workers** |
| `GET /accounts/:id/workers/subdomain` | 200, a workers.dev subdomain exists (value redacted) |
| `GET /accounts/:id/workers/domains` | 200, 0 custom domains |
| `GET /accounts/:id/queues` | 200, **0 queues** |
| `GET /accounts/:id/hyperdrive/configs` | 200, **0 configs** |
| `GET /accounts/:id/d1/database` | 200, **5 D1 databases** |
| `GET /accounts/:id/workers/durable_objects/namespaces` | 200, **2 namespaces** |
| `GET /accounts/:id/storage/kv/namespaces` | 200, 0 |
| `GET /accounts/:id/pages/projects` | 200, 0 |
| `GET /accounts/:id/billing/profile` | 404, code 1324 (no billing profile loaded) |

Existing Worker names (must not be clobbered): `azin-demo-proxy`, `empire-tycoon-api`,
`h5zfyreluous`, `legends-never-die`, `mozmozmoz`, `personal-ai-agent`, `relay-mt63pre0`,
`telegram-ai-agent`, `virtualworld`.

Existing DO namespaces belong to other apps (`personal-ai-agent_PersonalAgent`,
`empire-tycoon-api_AuthCryptoDO`). New namespaces will be prefixed `dominion-`.

### 3.1 Credential assessment (no values reproduced)

- The API token is **account-scoped**: it reads account resources but cannot verify itself and
  cannot read user-level membership. It is not a Global API Key (good), but it is **over-broad by
  construction** and its exact permission set is unverifiable.
- The token was pasted in plaintext in the brief. Treat it as **compromised on arrival**. Rotate it
  after provisioning the two scoped tokens described in `SECURITY_PLAN.md §7`.
- The R2 S3 key pair is likewise compromised and currently inert (R2 disabled). Rotate on enable.
- Do **not** put any of these in `.env` committed files, `.dev.vars` in git, shell history, or CI
  logs. Stage 1 will use `.dev.vars` (git-ignored) locally and `wrangler secret put` in production.

### 3.2 Plan reality check

Cloudflare's published limits (verified today on `developers.cloudflare.com`, not from memory):

- Workers Free: 100,000 requests/day, **10 ms CPU/request**, 5 cron triggers, 20k static asset files.
- Workers Paid: no request cap, 5 min CPU (default 30 s), 1,000 cron triggers, 100k assets.
- Hyperdrive: **included on Free with 100,000 DB statements/day**; unlimited on Paid.
- Queues: **available on Free with 10,000 operations/day** (24 h retention, non-configurable);
  Paid: 1M ops/month included, 4–14 day retention, dead-letter queues.
- Durable Objects: WebSocket Hibernation is the recommended API; **batch 50–100 ms / 50–100
  messages**; attachments max 16 KB; one DO can hold thousands of sockets.

Implication: **Workers Paid (~$5/month) is required for a real launch** — not for the features
themselves (most now exist on Free), but for 10 ms CPU (password hashing, battle math, SSR),
100k req/day (a 500-user world exceeds it), and usable Queue retention. This is a chargeable
resource and therefore **requires the owner's explicit approval** (Section 12, D2).

---

## 4. What does *not* exist and must be supplied

1. **Production MySQL.** Hyperdrive requires a MySQL host reachable over the public internet with
   TLS (modes `REQUIRED`/`VERIFY_CA`/`VERIFY_IDENTITY`; plaintext is refused). The local 8.4.7
   instance is loopback-only and unsuitable. There is no provider, no host, no database, no user.
2. **A domain / zone.** The account has zero zones. Without one, only `*.workers.dev` staging is
   possible; the spec's `game.` / `admin.` split and secure cookies (`__Host-`, SameSite) need a
   real registrable domain.
3. **R2 bucket** (enable R2 in dashboard first). Needed for generated art, flags at scale, exports
   and encrypted logical backups. The free tier (10 GB) is sufficient initially.
4. **Scoped deploy credentials** and, if the owner wants unattended CI, a deploy token limited to
   Workers Scripts / Hyperdrive / Queues / R2 on this account only.
5. **Admin bootstrap secret** (one-time), TOTP issuer name, and a decision on the admin hostname.
6. **Legal/data inputs**: country reference dataset sign-off, region geometry licence, and the
   Persian copy review.

None of these will be invented. Stage 1 can start on the parts that do not need them (monorepo,
domain, schema, UI shell, local MySQL, tests) while they are resolved.

---

## 5. Product decisions proposed (and why)

These are the load-bearing choices; everything else follows from them.

| # | Decision | Rationale |
| --- | --- | --- |
| P1 | **One world, id `world_1`, never reset.** | Matches the spec. No sharding by region; one authoritative row. |
| P2 | **Money is `BIGINT` centi-IRU (1 IRU = 100). Resources are `BIGINT` milli-units (1 unit = 1,000).** | No floating point anywhere in the ledger. Same technique proven in `fat-war`/`world-war-iii`. |
| P3 | **National currency is a policy surface, not a second ledger.** Treasury and all trade settle in IRU; each country has `currency_code` + derived `fx_index` that scales domestic tax yield and import costs. | Gives "national currency" real gameplay meaning without a multi-currency settlement engine that would sink Stage 2. |
| P4 | **Continuous accrual, lazily materialised.** Every owned country stores `last_settled_at`; production/upkeep are computed from elapsed time on read and on a 60 s sweep. No per-country timer, no whole-world recompute. | Meets "no turns" and survives restarts; scales to 195 countries trivially. |
| P5 | **Daily fiscal settlement at 00:00 UTC** with one immutable row per country per day. | Predictable return rhythm, auditable budget, idempotent by unique key. |
| P6 | **Game speed 1× real time** at launch (`world.time_scale = 1.0`, configurable 0.25–4.0). | The world is human-only; accelerating time would let one timezone raid another during sleep. 1× is the only defensible default for a single global world. |
| P7 | **Battle is a persisted, phased simulation** (staging → advance → engagement → exploitation → resolution), ticked every 5 min, with player decisions at phase gates. Deterministic PRNG seeded by `operation_id`. | Gives "meaningful decisions during battle" without twitch combat or client authority; replayable for audits and bug reports. |
| P8 | **Territory = country → 6–14 strategic regions** (from geoBoundaries ADM1, simplified), with separate `regional_control` rows. | Makes occupation/peace meaningful; keeps the map a *supporting* view, not the main interface. |
| P9 | **Market matching is serialised per resource by a row lock on `market_books`.** | Single-writer semantics without a second source of truth; portable to VPS unchanged. |
| P10 | **Admin is a separate app, worker, cookie, session table and RBAC graph.** Same database, separate schema prefix `admin_*`, separate Hyperdrive config (separate DB user with narrower grants). | An XSS or auth bug in the game must not become an admin compromise. |
| P11 | **No Redis, no microservices, no ORM magic for critical paths.** Drizzle for schema/queries; hand-written SQL for locking, ledgers, and reports. | Matches both deployment targets and the owner's proven stack. |
| P12 | **Ports & adapters**: `game-domain` imports nothing but TypeScript. `application-services` depends on interfaces. Workers/Fastify are adapters. | VPS migration is a config change, not a rewrite. |

---

## 6. Findings that change the plan (risk register, condensed)

| Risk | Evidence | Mitigation |
| --- | --- | --- |
| No reachable MySQL | Hyperdrive configs = 0; local DB is 127.0.0.1 | Owner selects provider (D1). Until then, Stage 1–2 run on local MySQL + `wrangler dev`; no production deploy. |
| Account may be Free plan | `subscriptions` empty; billing profile 404 | Budget approval for Workers Paid; design must also degrade gracefully (queue-free mode) for staging. |
| Token cannot be audited | `/user/tokens/verify` 401 | Issue two scoped tokens; keep read-only and deploy credentials separate. |
| R2 disabled | explicit 403 | Enable R2 (free tier) or defer image hosting to Worker assets; art stays < 2 MB total for Stage 1. |
| No domain | 0 zones | Use `*.workers.dev` for staging; production blocked until D3. |
| 10 ms CPU on Free | official limits | Paid plan; also keep per-request CPU < 20 ms by precomputing battle ticks and daily settlements off the request path. |
| Queue at-least-once | official docs | Every consumer idempotent; transactional outbox; DLQ + replay runbook. |
| DO is not a second DB | spec + docs | DO stores presence/socket attachments only (≤16 KB); all durable state in MySQL. |
| Hyperdrive query budget on Free | 100k statements/day | No N+1, one connection per request, query cache for read models; paid plan for launch. |
| Dev box cannot prove 5,000 users | 2 vCPU / 1.9 GB | Load tests run against staging (Cloudflare or `app-01` VPS) with k6; local runs only validate correctness. Report measured, not aspirational, numbers. |
| Persian RTL + dense data on 360 px | design requirement | Two-tier typography, progressive disclosure, bottom nav, sheets; visual QA at 360/390/768/1440 with Playwright screenshots. |
| Data licences | country/region datasets | Record source + licence per dataset in `packages/geography/DATA_SOURCES.md`; geoBoundaries CC-BY-4.0 attribution in-app. |
| Long-run world drift | persistent economy | Nightly reconciliation job: ledger sum vs balance, resource sum vs production, orphan checks; alert on variance. |

---

## 7. Proposed architecture (summary)

Monorepo, pnpm workspaces:

```
apps/player-web      React 19 + Vite + custom CSS design system (RTL-first)
apps/admin-web       separate React app, separate bundle, no shared routes
apps/player-worker   Hono + Workers Static Assets + Hyperdrive + Queues + DO
apps/admin-worker    Hono + separate hostname/cookie/session/Hyperdrive binding
apps/node-server     Fastify + mysql2 + ws (VPS parity target)

packages/game-domain        pure rules: economy, production, construction, research,
                            military, battle, diplomacy, trade matching, territory
packages/application-services  use cases + ports (repos, clock, ids, events)
packages/database           Drizzle schema, SQL migrations, repositories
packages/contracts          zod request/response schemas shared by web & workers
packages/realtime           channel protocol, DO client, client hooks
packages/game-config        config registry definitions + defaults + validation
packages/geography          country + region datasets, importer, topology
packages/design-system      tokens, primitives, RTL utilities
packages/shared             ids, money, time, result types, errors
```

Request path (authoritative):

```
client command → authn (opaque session) → authz (owns country?) → zod validate
→ idempotency check (unique key) → BEGIN
   lock country row FOR UPDATE
   domain rule → apply state change → ledger entries → game_event → outbox row
COMMIT → enqueue outbox dispatcher → return authoritative view
```

Realtime: `player-worker /ws` → `ChannelDO` (one per logical channel: `world`, `country:<id>`,
`alliance:<id>`, `dm:<a>:<b>`). DO broadcasts typed envelopes; MySQL remains the only truth, and the
client refetches on reconnect.

Scheduling: one 1-minute cron (`sweep`) + one daily cron (`settle`). The sweep claims due
`scheduled_actions` with `FOR UPDATE SKIP LOCKED`, processes a bounded batch, and enqueues
notifications. Battle ticks are scheduled actions, not loops.

---

## 8. Proposed gameplay (summary)

- **Selection**: 195 country cards with flag, region, population band, resource profile, industry
  profile, neighbours, and live ownership. Atomic claim (`UPDATE … WHERE owner_id IS NULL` +
  unique index + ownership history row).
- **Command centre**: 5 KPI cards (treasury, stability, energy balance, readiness, alerts), one
  "since you left" digest, one primary action rail. Everything else behind tabs.
- **Economy**: 6 tradeable resources (oil, energy, food, steel, aluminium, rare minerals) plus
  money, workforce and industrial capacity as non-tradeable constraints. Energy and workforce are the two
  binding constraints; food shortage hits stability; debt hits growth and FX.
- **Construction**: 14 building families, 5 levels, real-time completion, resource draw at start,
  upkeep thereafter.
- **Research**: 8 branches, 48 techs, real modifiers (yield, efficiency, unlock, battle).
- **Military**: 12 unit types, personnel pool, equipment from industry, readiness/supply decay.
- **War**: phased operations, 3–5 player decisions per operation, occupation of regions, capitulation
  at capital + threshold, peace terms that transfer control, not "delete the player".
- **Diplomacy**: 8 treaty types with explicit accept/expire/violation records.
- **Alliances**: roles, shared projects, optional treasury with per-transfer authorization.
- **Market**: player-only order book, escrow, partial fills, contracts, analytics.
- **News/events**: every item derived from a persisted `game_events` row; templates render text;
  no fabricated outcomes.

---

## 9. Proposed data approach (summary)

MySQL 8.4, InnoDB, `utf8mb4`, UTC, `DATETIME(3)`, `READ COMMITTED`, explicit transactions,
`BIGINT` money/resources, immutable ledgers, append-only audit, transactional outbox, idempotency
table, `scheduled_actions` with `SKIP LOCKED`, soft-delete only where the spec requires history.
≈ 95 tables across identity, world, economy, construction, research, military, territory,
diplomacy, alliances, trade, social, events, admin, ops. Full design in `DATABASE_DESIGN.md`.

---

## 10. Proposed deployment approach (summary)

- Staging first on `*.workers.dev` (player + admin), local MySQL via `wrangler dev --remote` is
  **not** usable for Hyperdrive without a public DB, so staging uses the provider DB.
- Production: `game.<domain>` and `admin.<domain>`, two Workers, two Hyperdrive configs, two
  cookie scopes, one MySQL, Queues + DLQ, DO namespaces, R2 for media, cron triggers, Turnstile on
  signup, Cloudflare Access (optional) in front of admin as defence in depth.
- Migrations run from CI/local with the direct MySQL DSN, never from the Worker.
- Backups: nightly `mysqldump --single-transaction` to R2 (encrypted, 30-day), weekly restore drill
  into a scratch schema with row-count and ledger-sum assertions.
- VPS parity: same schema, same services, Fastify + `ws` + PM2/systemd, documented in
  `DEPLOYMENT_PLAN.md §9`.

---

## 11. Five-stage roadmap (summary)

| Stage | Theme | Exit criterion |
| --- | --- | --- |
| 1 | Foundation & identity | Deployable shell: monorepo, design system, auth, MySQL schema + migrations, country data, health, admin bootstrap + MFA, staging URL. |
| 2 | World, ownership, economy | Two real accounts claim two countries, produce, build, trade on a live order book, with admin economy controls. Ledger reconciles. |
| 3 | Military, territory, diplomacy | Two players fight a phased war over regions, sign a ceasefire, form an alliance, research a tech that changes battle math. |
| 4 | Live world & ops centre | WebSockets, presence, notifications, news, chat, alliances comms, rankings, full admin modules, event builder, analytics, audit. |
| 5 | Hardening & launch | Security assessment, concurrency + load + integrity tests, mobile perf + visual QA, backup restore drill, production deploy, runbooks. |

Detailed task breakdown and acceptance tests: `IMPLEMENTATION_ROADMAP.md`.

---

## 12. Decisions required from the owner

| ID | Decision | Options | Default recommendation |
| --- | --- | --- | --- |
| D1 | **Production MySQL** | (a) PlanetScale MySQL via Cloudflare billing; (b) Aiven/TiDB free tier for staging; (c) self-hosted MySQL on `app-01` with public TLS + domain; (d) stay local-only and defer prod | (c) if `app-01` can expose 3306 with a cert; otherwise (a) for prod + (b) for staging. Any paid DB needs approval. |
| D2 | **Workers Paid (~$5/mo)** | approve / decline | Approve. Free plan's 10 ms CPU and 100k req/day cannot host a 500-user world. |
| D3 | **Domain** | register/transfer a domain into this account, or supply an existing zone | Needed for `game.` / `admin.` and `__Host-` cookies. |
| D4 | **Repo** | new private `khiyarusa/dominion` / other name / reuse an existing repo | New private repo, `main`, docs first. |
| D5 | **R2** | enable R2 in dashboard (free tier) / skip media hosting | Enable; needed for art, exports, encrypted backups. |
| D6 | **Admin hostname & bootstrap** | `admin.<domain>` + one-time bootstrap token e-mailed to owner | Approve; no public admin registration ever. |

Until D1–D6 are answered, implementation can proceed **only** on: monorepo, design system, domain
package, schema/migrations against local MySQL, country/region ingestion, auth design, and tests.
No production deploy, no paid resource, no DNS change.

---

## 13. Discovery evidence

- Commands used were read-only: `ls`, `find`, `cat`, `ps`, `ss`, `mysql -e "select version(); show databases;"`,
  `gh repo list`, `gh repo view`, and `GET` requests to `api.cloudflare.com`.
- No file outside this workspace was written except `/tmp/opencode/cf.env` (mode 600) and two probe
  scripts in `/tmp/opencode`; they contain no secrets in their source and will be deleted after the
  owner rotates the token.
- No deployment, migration, bucket, queue, namespace, DNS record, or database was created.
