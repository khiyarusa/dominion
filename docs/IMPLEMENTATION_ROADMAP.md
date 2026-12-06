# IMPLEMENTATION ROADMAP — WORLD WAR III: DOMINION

Five stages, exactly as mandated. Each stage ends with a working, deployable slice and a Persian
report containing real test output. No stage is "done" on placeholders.

Effort is expressed in **focused work blocks (~7 h)**, not calendar promises.

---

## Stage 0 — Preconditions (owner actions, parallel)

| # | Item | Blocks | Owner |
| --- | --- | --- | --- |
| D1 | MySQL provider choice + credentials | Stage 1 staging deploy, Stage 2+ | owner |
| D2 | Workers Paid approval | production launch; staging can limp on Free | owner |
| D3 | Domain/zone | custom hostnames, `__Host-` cookies in prod | owner |
| D4 | Repo creation | git history from day one | owner approves name |
| D5 | Enable R2 | media, backups | owner |
| D6 | Admin hostname + bootstrap policy | admin deploy | owner |

Everything below the line "Can start without D1–D6" is genuinely independent: monorepo, domain,
schema, design system, local MySQL, data ingestion, unit/integration tests.

---

## Stage 1 — Foundation and product identity

**Goal:** a real, deployable shell with identity, schema, data and design — no gameplay yet.

### 1.1 Workspace and quality gates (2 blocks)
- `pnpm` workspaces, `tsconfig` base (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`),
  ESLint 9 flat config with import-boundary rules, Prettier, Vitest, Playwright config.
- `packages/shared`: money, resource units, time, Result, ULID, errors, logger interface.
- CI: typecheck, lint, unit, build, `wrangler deploy --dry-run`, secret scan, bundle-size check.

### 1.2 Database (3 blocks)
- Drizzle schema + 12 migrations for the tables in `DATABASE_DESIGN.md` that Stage 1 needs
  (identity, world, countries, ownership, state, regions, config, audit, ops).
- Migration runner with advisory lock + checksum drift detection.
- Seeds: world, 195 countries, reference stats, starting profiles, config defaults.
- Integration harness: Testcontainers-less local MySQL 8.4 (the existing `.tools` instance),
  schema-per-test-worker, truncate strategy.

### 1.3 Country and region data (3 blocks)
- Ingest ISO 3166 + REST Countries + World Bank indicators; store raw with source/date.
- Normalise to tiers; produce `country_starting_profiles`; diff report vs. real stats.
- geoBoundaries ADM1 → dissolve to 6–14 regions per country; simplified geometry → R2/assets;
  adjacency graph derived from borders; checksum + attribution.
- `DATA_SOURCES.md` with licence and retrieval date per dataset.

### 1.4 Auth and sessions (3 blocks)
- Signup, e-mail verify (dev mailer), login, logout, reset, session rotation, CSRF, Turnstile hook.
- Argon2id via WASM with peppers; timing-safe comparisons; rate limits (DO token bucket).
- Auth UI: login, signup, verify, reset, error states, RTL.

### 1.5 Design system + shells (4 blocks)
- Tokens, typography (Vazirmatn/Archivo subset), primitives, RTL utilities, focus rings.
- `AppShell`, bottom nav, top bar, sheets, toasts, empty/loading/error states.
- Player shell with placeholder routes for all 22 pages; admin shell with its own layout.
- Generate the 8 hero images; optimise; build an image budget check.

### 1.6 Player and admin Workers (3 blocks)
- Hono app, env validation, health/ready, request id, error mapping, security headers/CSP.
- Hyperdrive connection factory (one connection per request, `disableEval`), graceful DB failure.
- Admin bootstrap + TOTP + RBAC skeleton + audit log; `/setup` one-time.
- Local dev: Vite proxy, `wrangler dev` with local MySQL (direct, not Hyperdrive).

### 1.7 Deploy + QA (2 blocks)
- Staging deploy (or documented blocker with a local `wrangler dev` equivalent).
- Playwright screenshots at 360/390/768/1440 for auth, selection, shells; axe scan.
- Lighthouse baseline recorded (even if below target at this stage).

**Exit criteria**
- Two accounts can sign up, verify, log in, and see an empty (no country claimed yet) shell.
- 195 countries + regions + profiles imported with a reproducible importer and a data report.
- Migrations run clean from zero and are idempotent; checksum drift detection works.
- Admin can log in with TOTP, and `/setup` is closed afterwards.
- All CI gates green; screenshots archived; **no gameplay claims**.

**Blockers if D1/D3 missing:** production URL and Hyperdrive. Stage still completes locally.

---

## Stage 2 — World, ownership, economy

**Goal:** two humans claim two countries and interact economically with real, reconciled state.

### 2.1 Claim and world state (2 blocks)
- Atomic claim transaction, ownership history, starting state seeding, new-player protection.
- Dormancy assertions: unowned countries have no ledger rows, no tick, no army, no market orders
  (enforced by domain guards + a nightly audit).
- Country selection UI wired to real data (filters, radar, confirm sheet, failure reasons).

### 2.2 Lazy accrual + sweep (3 blocks)
- `last_settled_at` projection, 60 s sweep, bounded catch-up, `scheduled_actions` with `SKIP LOCKED`.
- Production formulas from GDD §6.3, resource ledger, capacity/binding-constraint display.
- Daily budget settlement at 00:00 UTC with breakdown rows; unique per country/day.
- Reconciliation job (`ledger sum == balance`, resource ledger == balance) + admin view.

### 2.3 Construction (3 blocks)
- 14 building families, 5 levels, cost reservation, duration, cancel/refund policy.
- Completion scheduling, capacity recompute, UI catalogue + active orders + disabled reasons.
- Concurrency tests: parallel duplicates produce one order.

### 2.4 Research (2 blocks)
- 48 techs, prerequisites, one active project, progress accrual, effects applied via a pure
  modifier resolver (no scattered if-statements).
- UI branch accordion, ETA, effect preview.

### 2.5 Market (4 blocks)
- Books, orders, matching under `market_books` lock, partial fills, fees, escrow, expiry.
- Sell/buy sheets with escrow preview; order book UI; my orders; candles aggregation.
- Tests: conservation of money/resources, no self-trade, concurrent matching, duplicate idempotency.

### 2.6 Economy UI + admin controls (3 blocks)
- Command centre with real digest, status block, decision card, action rail.
- Economy overview with waterfall and resource meters; policies screen.
- Admin: economy parameters, per-country ledger drill-down, adjustment with reason + audit.

**Exit criteria**
- Two accounts trade steel for money; both ledgers reconcile exactly; fees accounted.
- A country with no energy shows reduced industry and names the constraint in the UI.
- Killing the worker mid-sweep neither double-charges nor loses a settlement.
- Unowned-audit returns zero violations for 7 simulated days.
- Admin adjustment produces a ledger row + audit row; no UPDATE on history.

**Evidence:** screenshots of selection, dashboard, build, market, admin adjustment; reconciliation
report; concurrency test output.

---

## Stage 3 — Military, territory, diplomacy

**Goal:** two players fight a limited war, occupy regions, sign a ceasefire, and form an alliance.

### 3.1 Force structure (2 blocks)
- Personnel/equipment pools, 12 unit types, recruitment, upkeep, readiness/supply decay.
- Order-of-battle UI, recruitment sheet with cost preview.

### 3.2 Operations and battle engine (5 blocks)
- Operation lifecycle + phases + scheduled ticks; decision gates with deadlines and standing orders.
- Deterministic combat model, battle/battle_event persistence, banded intel.
- Region control, occupation, capitulation, ceasefire/peace transitions.
- Replay tool (admin) and a domain test that replays 1,000 seeded battles identically.

### 3.3 Diplomacy (3 blocks)
- Offers, treaties, parties, expiry, violations; acceptance transaction; UI composer/inbox.
- Relations, sanctions, recognition; treaty violation evidence.

### 3.4 Alliances (2 blocks)
- Create/apply/roles, projects, optional treasury with approval quorum, alliance channel (HTTP
  polling first; realtime in Stage 4), history.

### 3.5 Admin military/diplomacy (2 blocks)
- Operations inspector, battle replay, force-resolve (deterministic), parameter pages, treaty
  explorer, violation rulings, alliance inspection.

### 3.6 Military UI (3 blocks)
- Military home, operations timeline, operation detail with decisions, territory list/map,
  battle report with factors (no fake precision).

**Exit criteria**
- A player attacks an unowned country → rejected.
- Two players run an operation; units cannot be double-committed; control changes are persisted and
  visible on both sides.
- Ceasefire requires both acceptances; a violated treaty is recorded and affects reputation.
- An alliance treasury withdrawal without quorum is rejected.
- 1,000 battle replays produce identical outcomes.

---

## Stage 4 — Live world and complete operations centre

**Goal:** the world feels alive: sockets, presence, news, chat, rankings, full admin.

### 4.1 Realtime (3 blocks)
- Channel DOs, hibernation, envelope batching, sequence numbers, reconnect/resync, presence.
- Worker → DO fan-out from the outbox consumer; per-user connection caps; origin checks.
- Client hooks with polling fallback.

### 4.2 Notifications, news, social (3 blocks)
- Notification pipeline (severity, categories, digest), news feed from `game_events`, templates.
- Profiles, country pages, rankings + daily snapshots, messaging, global chat with moderation.

### 4.3 Admin completion (4 blocks)
- Overview telemetry, users (restrictions/sessions/transfers), countries, events builder,
  analytics, config registry with approval + impact preview, operations (jobs/DLQ/backups/
  reconciliation), security (admins/audit verifier).

### 4.4 Alliances and diplomacy realtime (1 block)
- Alliance channel, live treaty notifications, presence in alliance list.

### 4.5 Visual and performance pass (2 blocks)
- Motion polish, empty states, 360 px audit, axe scan, Lighthouse, bundle budget enforcement.

**Exit criteria**
- Two browsers see a market fill and a battle update in < 1 s on staging.
- Reconnect after airplane mode resyncs without duplicate events.
- Admin overview shows live counts; stopping the DB shows `degraded`, not fake numbers.
- Event builder publishes a scheduled event that reaches only the targeted audience.
- Audit hash chain verifies after 1,000 admin actions.

---

## Stage 5 — Hardening and public launch

**Goal:** prove it, then open it.

### 5.1 Security (3 blocks)
- Full authz matrix (IDOR), CSRF, XSS, injection, rate-limit bursts, TOTP replay, admin isolation.
- Dependency and secret scans; CSP validation; header checks; error-verbosity review.
- Fix all high/critical; document accepted risks.

### 5.2 Correctness and concurrency (3 blocks)
- Property-based tests for ledger conservation, resource conservation, ownership uniqueness.
- Parallel command storms (claim, build, trade, treaty accept) with invariant assertions.
- Restart/recovery drills: kill workers mid-sweep, mid-settlement, mid-battle; verify catch-up.

### 5.3 Load and performance (3 blocks)
- k6 against staging: ramp to 500 concurrent (baseline), then 5,000 connections; record p50/p95/p99,
  error rate, DB statements/request, DO message rate.
- Mobile: Lighthouse CI + Playwright CPU/network throttling; Web Vitals from real sessions.
- Tune indexes, batch sizes, and cache TTLs based on measurements; document before/after.

### 5.4 Visual QA (2 blocks)
- Full screenshot matrix + axe + 200% zoom + reduced motion; fix findings; archive evidence.

### 5.5 Operations (2 blocks)
- Backup restore drill with checksum assertion; queue drain/replay; world pause test; rollback
  rehearsal; incident tabletop; runbooks finalized.

### 5.6 Launch (2 blocks)
- Production config, DNS, secrets, migrations, deploy, smoke.
- Soft launch to a small allowlist for 48 h, watch metrics, then open registration.
- Final report: URLs, docs, test reports, known limitations.

**Exit criteria**
- Zero open high/critical security findings.
- Zero reconciliation variance over 7 days of simulated play.
- Measured p95 API < 500 ms at 500 concurrent users under documented conditions; realtime
  propagation < 500 ms in-region.
- Restore drill reproduces ledger sums exactly.
- Lighthouse mobile performance ≥ 85 on the dashboard.
- Owner signs the launch checklist.

---

## Cross-cutting definition of done (every stage)

1. TypeScript strict, no `any` escapes without a comment and an issue.
2. Unit tests for new domain rules; integration tests for new transactions; e2e for the new flow.
3. No secret in code, logs, tests or fixtures.
4. Migration + seed are reproducible from zero.
5. Admin controls exist for every new tunable (or an explicit note why not).
6. Persian copy reviewed; RTL screenshot captured.
7. Performance budget respected; no new dependency without a justification note.
8. Persian stage report with real command output, screenshots, commit hashes, and open issues.

---

## Risk-adjusted sequencing notes

- **If MySQL stays unavailable:** complete Stage 1 locally, build the full schema and domain tests,
  and stop before any staging claim. Do not fake a deployment.
- **If Workers Paid is declined:** Stage 1–3 still work on Free for development, but Stage 4 realtime
  and Stage 5 load tests must be honest about 10 ms CPU and 100k req/day; launch would be reckless.
- **If the domain is delayed:** use workers.dev with a non-production banner; cookies fall back to
  `__Secure-` without the `__Host-` prefix (documented deviation, not silent).
- **If only one operator is available:** the admin's second-approval rule is replaced by a
  time-delayed confirmation (15 min) + mandatory reason + audit, never removed.
- **Scope guard:** no feature enters a stage unless it has a rule, a test, an admin control and a UI
  state. "We'll wire it later" is a rejected outcome.
