> **Implementation note (2026-12-07):** the shipped D1 schema has ~38 tables and uses SQLite dialect; this document describes the larger MySQL target. The economy simplification migration (`0008`) is the current source of truth for FX removal/output/materials.

# DATABASE DESIGN — WORLD WAR III: DOMINION

Target: **MySQL 8.4 LTS** (InnoDB). MariaDB is *not* a target for production; it is tolerated only
for the legacy local instance. All timestamps UTC. All money/resources integer fixed-point.

---

## 1. Conventions

| Rule | Value |
| --- | --- |
| Engine / row format | `InnoDB`, `ROW_FORMAT=DYNAMIC` |
| Charset / collation | `utf8mb4` / `utf8mb4_0900_ai_ci` |
| Time | `DATETIME(3)` UTC, never `TIMESTAMP` (avoids session TZ surprises) |
| Primary keys | `BIGINT UNSIGNED AUTO_INCREMENT` internally; public entities also get `public_id CHAR(26)` (ULID) |
| Booleans | `TINYINT(1)` |
| Money | `BIGINT` **credits** (whole units in the shipped build; signed, so bugs surface instead of wrapping) |
| Resources | `BIGINT` **milli-units** (scale 1000) |
| Ratios | `INT` basis points 0–10000 |
| JSON | `JSON` only for payloads/terms that are schema-validated in the app; never for core amounts |
| Soft delete | only `users`, `countries` (never hard-delete a player's history); ledgers are append-only |
| Naming | `snake_case`, plural tables, `fk_`/`idx_`/`uq_`/`ck_` prefixes |
| Migrations | `NNNN_description.up.sql` + optional `.down.sql`, applied by an advisory-locked runner, recorded in `schema_migrations` |
| Isolation | `READ COMMITTED` for commands; explicit `FOR UPDATE` where stated |

**Never** store money as `FLOAT`/`DOUBLE`. **Never** update a ledger row. Corrections are new rows.

---

## 2. Schema map

```
identity      users, user_credentials, sessions, user_preferences, user_security_events,
              user_restrictions
world         game_worlds, countries, country_reference_stats, country_starting_profiles,
              country_state, country_ownership, ownership_history, country_regions,
              regional_control, occupation_records, territorial_transfers
economy       treasuries, financial_ledger, resource_balances, resource_ledger,
              production_facilities, economic_policies, budget_settlements, budget_lines,
              loans
construction  building_types, construction_orders
research      technologies, country_technologies, research_projects, research_history
military      unit_types, military_units, personnel_pools, equipment_stock,
              military_operations, operation_forces, operation_decisions, battles,
              battle_ticks, battle_events, military_history
diplomacy     diplomatic_offers, treaties, treaty_parties, treaty_violations,
              diplomatic_relations
alliances     alliances, alliance_members, alliance_applications, alliance_projects,
              alliance_treasury, alliance_treasury_grants, alliance_messages,
              alliance_history
trade         market_books, market_orders, market_fills, trade_contracts,
              trade_contract_deliveries, market_candles
social        conversations, conversation_participants, messages, notifications,
              notification_preferences, player_reports, moderation_actions,
              ranking_snapshots
events        game_events, event_templates, world_events, event_logs,
              scheduled_actions, outbox_events, processed_messages,
              idempotency_records, channel_sequences
admin         admin_users, admin_roles, admin_permissions, admin_role_permissions,
              admin_sessions, admin_mfa, admin_audit_logs, admin_login_events,
              game_configuration, configuration_versions, configuration_approvals,
              feature_flags
ops           background_jobs, job_attempts, reconciliation_records, backup_records,
              system_health_records
```

~95 tables. Each exists because a subsystem in the GDD needs durable history; none is decorative.

---

## 3. Identity

```sql
CREATE TABLE users (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id      CHAR(26)        NOT NULL,
  handle         VARCHAR(24)     NOT NULL,
  email          VARCHAR(254)    NOT NULL,
  email_verified_at DATETIME(3)  NULL,
  display_name   VARCHAR(48)     NOT NULL,
  locale         ENUM('fa','en') NOT NULL DEFAULT 'fa',
  status         ENUM('active','restricted','suspended','banned') NOT NULL DEFAULT 'active',
  reputation     INT             NOT NULL DEFAULT 0,
  created_at     DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_seen_at   DATETIME(3)     NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_public (public_id),
  UNIQUE KEY uq_users_handle (handle),
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_status_seen (status, last_seen_at)
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC;

CREATE TABLE user_credentials (
  user_id        BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  password_hash  VARBINARY(255) NOT NULL,
  algo           VARCHAR(24)    NOT NULL DEFAULT 'argon2id',
  params_json    JSON           NOT NULL,
  must_change    TINYINT(1)     NOT NULL DEFAULT 0,
  updated_at     DATETIME(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_cred_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE sessions (
  id             BINARY(32)    NOT NULL PRIMARY KEY,   -- SHA-256 of the opaque token
  user_id        BIGINT UNSIGNED NOT NULL,
  csrf_hash      BINARY(32)    NOT NULL,
  ip_hash        BINARY(16)    NULL,
  user_agent     VARCHAR(255)  NULL,
  created_at     DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_used_at   DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at     DATETIME(3)   NOT NULL,
  revoked_at     DATETIME(3)   NULL,
  UNIQUE KEY uq_sessions_user_expiry (user_id, expires_at),
  KEY idx_sessions_user (user_id),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
```

`user_security_events` (append-only): `user_id, kind ENUM('login_ok','login_fail','password_change',
'session_revoke','email_verify','restriction'), ip_hash, meta_json, created_at`.

`user_restrictions`: `user_id, kind, reason, starts_at, ends_at, issued_by_admin_id, revoked_at`.
Restrictions are additive; `users.status` is the cached effective state.

---

## 4. World, countries, ownership, regions

```sql
CREATE TABLE game_worlds (
  id            TINYINT UNSIGNED NOT NULL PRIMARY KEY,     -- always 1
  slug          VARCHAR(24)  NOT NULL,
  name_fa       VARCHAR(80)  NOT NULL,
  status        ENUM('live','paused','maintenance') NOT NULL DEFAULT 'live',
  time_scale_bp INT UNSIGNED NOT NULL DEFAULT 10000,        -- 10000 = 1.00x
  epoch_at      DATETIME(3)  NOT NULL,
  created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CHECK (id = 1)                                            -- one world, enforced by the DB
);

CREATE TABLE countries (
  id              SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code            CHAR(3)      NOT NULL,                    -- ISO 3166-1 alpha-3
  iso2            CHAR(2)      NOT NULL,
  name_fa         VARCHAR(96)  NOT NULL,
  name_en         VARCHAR(96)  NOT NULL,
  continent       ENUM('AF','AS','EU','NA','SA','OC','AN') NOT NULL,
  subregion       VARCHAR(48)  NOT NULL,
  capital_region_id INT UNSIGNED NULL,
  population      BIGINT UNSIGNED NOT NULL,
  currency_code   CHAR(3)      NOT NULL,
  owner_id        BIGINT UNSIGNED NULL,
  claimed_at      DATETIME(3)  NULL,
  status          ENUM('unowned','owned','admin_hold','collapsed') NOT NULL DEFAULT 'unowned',
  version         INT UNSIGNED NOT NULL DEFAULT 0,          -- optimistic checks
  created_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_countries_code (code),
  UNIQUE KEY uq_countries_owner (owner_id),                 -- one country per user
  KEY idx_countries_status_continent (status, continent),
  CONSTRAINT fk_countries_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB;
```

`uq_countries_owner` is the last line of defence: even a buggy claim path cannot give one user two
countries. `owner_id NULL` is the dormant state; the application must **never** treat NULL as
"simulate with defaults".

```sql
CREATE TABLE country_ownership (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  country_id   SMALLINT UNSIGNED NOT NULL,
  user_id      BIGINT UNSIGNED NOT NULL,
  started_at   DATETIME(3) NOT NULL,
  ended_at     DATETIME(3) NULL,
  end_reason   ENUM('conquered','resigned','admin_transfer','banned','world_pause') NULL,
  UNIQUE KEY uq_ownership_open (country_id, ended_at),      -- one open tenure per country
  KEY idx_ownership_user (user_id, started_at),
  CONSTRAINT fk_own_country FOREIGN KEY (country_id) REFERENCES countries(id),
  CONSTRAINT fk_own_user    FOREIGN KEY (user_id)    REFERENCES users(id)
) ENGINE=InnoDB;
```

`ownership_history` mirrors the same facts as an immutable audit row (event, actor, admin id,
previous/new owner, reason, request id). Two tables on purpose: `country_ownership` is the queryable
timeline; `ownership_history` is the legal record and is never updated.

### 4.1 Reference vs balance separation

- `country_reference_stats(country_id, source, retrieved_at, population, gdp_iru, energy_twh, ...)`
  — one row per source version, imported, **never read by the simulation directly**.
- `country_starting_profiles(country_id, resource_tier_json, industry_tier, infra_tier,
  workforce_tier, stability_bp, gdp_bp, notes)` — the **only** input to `country_state` seeding.
  Editable by Game Director with an audit row.

`country_state` is per-country mutable simulation state (one row): `gdp_iru, treasury_ref,
stability_bp, satisfaction_bp, war_exhaustion_bp, inflation_bp, fx_index_bp, debt_iru,
tax_rate_bp, civil_budget_bp, research_funding_bp, last_settled_at, updated_at, version`.

### 4.2 Regions

`country_regions(id, country_id, code, name_fa, name_en, kind ENUM('capital','core','industrial',
'coastal','border','resource','remote'), population, area_km2, geometry_ref, adjacency_json,
resource_profile_json, fortification_level, version)`.

`geometry_ref` points to a simplified GeoJSON object in R2 (or a compressed blob) — **not** loaded
by the dashboard, only by the territory view. Province data from geoBoundaries ADM1, dissolved to
6–14 regions per country, with attribution.

`regional_control(region_id PK, controller_country_id, occupier_country_id NULL, control_bp,
contested_bp, since, updated_at)` — every country's own regions start at `control_bp=10000,
controller=self`. Only owned countries are ever written here.

`occupation_records`, `territorial_transfers` are append-only histories with treaty/operation refs.

---

## 5. Economy and the ledger

```sql
CREATE TABLE treasuries (
  country_id   SMALLINT UNSIGNED NOT NULL PRIMARY KEY,
  balance      BIGINT NOT NULL DEFAULT 0,          -- centi-IRU, may be negative (overdraft)
  reserved     BIGINT NOT NULL DEFAULT 0,          -- escrow + construction holds
  debt         BIGINT NOT NULL DEFAULT 0,
  updated_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  version      BIGINT UNSIGNED NOT NULL DEFAULT 0,
  CHECK (reserved >= 0),
  CONSTRAINT fk_treas_country FOREIGN KEY (country_id) REFERENCES countries(id)
) ENGINE=InnoDB;

CREATE TABLE financial_ledger (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  country_id    SMALLINT UNSIGNED NOT NULL,
  account       ENUM('treasury','escrow','market_fee','research','military','construction',
                     'debt','trade','reparations','admin_adjustment') NOT NULL,
  direction     ENUM('debit','credit') NOT NULL,
  amount        BIGINT UNSIGNED NOT NULL,          -- always positive; direction carries sign
  balance_after BIGINT NOT NULL,                   -- running balance for that account+country
  reason        VARCHAR(48) NOT NULL,              -- machine key, e.g. 'budget.tax'
  ref_type      VARCHAR(24) NULL,
  ref_id        BIGINT UNSIGNED NULL,
  request_id    BINARY(16) NULL,
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_fin_country_time (country_id, created_at),
  KEY idx_fin_ref (ref_type, ref_id),
  CONSTRAINT fk_fin_country FOREIGN KEY (country_id) REFERENCES countries(id)
) ENGINE=InnoDB;
```

Rules:
- A command that moves money writes **both** sides (debit + credit) in the same transaction.
- `balance_after` is computed under the treasury row lock, so the ledger is self-checking.
- Admin financial corrections use `account='admin_adjustment'` with `admin_audit_logs` linkage;
  they never update or delete history.
- Nightly reconciliation: `SUM(signed amount) per country == treasury.balance` (assert exact).

```sql
CREATE TABLE resource_balances (
  country_id SMALLINT UNSIGNED NOT NULL,
  resource   ENUM('oil','energy','food','steel','aluminium','rare_minerals') NOT NULL,
  amount     BIGINT NOT NULL DEFAULT 0,             -- milli-units
  reserved   BIGINT NOT NULL DEFAULT 0,
  capacity   BIGINT NOT NULL DEFAULT 0,             -- daily production snapshot
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (country_id, resource),
  CHECK (amount >= 0 AND reserved >= 0),
  CONSTRAINT fk_res_country FOREIGN KEY (country_id) REFERENCES countries(id)
) ENGINE=InnoDB;

CREATE TABLE resource_ledger (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  country_id  SMALLINT UNSIGNED NOT NULL,
  resource    ENUM('oil','energy','food','steel','aluminium','rare_minerals','workforce') NOT NULL,
  delta       BIGINT NOT NULL,                      -- + produced, - consumed
  balance_after BIGINT NOT NULL,
  reason      VARCHAR(48) NOT NULL,                 -- 'production','upkeep','construction','trade'
  ref_type    VARCHAR(24) NULL,
  ref_id      BIGINT UNSIGNED NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_resledger_country_time (country_id, created_at),
  KEY idx_resledger_ref (ref_type, ref_id)
) ENGINE=InnoDB;
```

`production_facilities` = instantiated buildings (`country_id, region_id, building_type_id, level,
status ENUM('active','damaged','occupied','building'), efficiency_bp, workers_required,
energy_required, created_at`).

`budget_settlements(id, country_id, settlement_date DATE, revenue_json, cost_json, balance_delta,
ledger_ref, created_at, UNIQUE(country_id, settlement_date))` + `budget_lines(settlement_id,
line_code, amount, meta_json)` for the drill-down UI.

`economic_policies(country_id PK, tax_rate_bp, civil_budget_bp, research_funding_bp,
infrastructure_bp, military_budget_bp, trade_policy ENUM('open','balanced','restricted'),
currency_policy ENUM('tight','neutral','loose'), updated_at, version)`.

`loans(id, lender_country_id NULL, borrower_country_id, principal, rate_bp, due_at, status,
created_at)` — used for inter-country lending in Stage 3+; NULL lender = central bank (config-driven,
not an NPC actor).

---

## 6. Construction and research

`building_types(id, key, name_fa, category, max_level, base_cost_json, base_time_seconds,
resource_input_json, upkeep_json, effect_json, requires_tech_id NULL, enabled)` — seeded from
config, editable by admins, versioned.

`construction_orders(id, public_id, country_id, region_id, building_type_id, target_level,
status ENUM('queued','active','paused','complete','cancelled'), started_at, complete_at,
cost_paid, refunded, idempotency_key, created_at, UNIQUE(idempotency_key),
UNIQUE(country_id, region_id, building_type_id, status_active_only))`. MySQL has no partial unique
index; enforce with a generated column `active_key` = `IF(status IN ('queued','active','paused'),
CONCAT(country_id,':',region_id,':',building_type_id), NULL)` + `UNIQUE(active_key)`.

`technologies(id, key, branch, tier, name_fa, cost_json, duration_seconds, prerequisites_json,
effects_json, enabled)`, `country_technologies(country_id, tech_id, unlocked_at, source)`.

`research_projects(id, public_id, country_id, tech_id, status, progress_bp, started_at,
complete_at, funding_bp, idempotency_key, UNIQUE(country_id, tech_id, status))` — at most one
`active` per country enforced by `active_key` generated column.

---

## 7. Military and war

`unit_types(id, key, branch, name_fa, personnel, equipment_cost_json, upkeep_per_day,
fuel_per_day, ammo_per_day, base_strength, tech_required_id NULL)`.

`military_units(id, country_id, unit_type_id, region_id, strength, readiness_bp, experience_bp,
supply_days, status ENUM('garrison','deployed','training','destroyed'), version, updated_at)` —
**batches**, not individual soldiers.

`military_operations(id, public_id, attacker_country_id, defender_country_id, type, status,
phase, target_region_ids_json, started_at, next_tick_at, ended_at, seed, outcome,
casualties_json, idempotency_key, created_at)`.

`operation_forces(operation_id, military_unit_id, committed_strength, PRIMARY KEY(operation_id,
military_unit_id))` — locking this table prevents a unit fighting twice.

`operation_decisions(id, operation_id, country_id, gate, decision, submitted_at, idempotency_key,
UNIQUE(operation_id, country_id, gate))`.

`battles(id, operation_id, region_id, tick_no, attacker_power, defender_power, control_delta_bp,
attacker_losses, defender_losses, prng_draw_json, created_at, UNIQUE(operation_id, region_id,
tick_no))` — the exact inputs are stored, so a battle is replayable byte-for-byte.

`battle_events(id, battle_id, seq, kind, payload_json)` feeds the battle report and the timeline UI.

`military_history` is an append-only projection for profiles (recruitment, losses, operations).

---

## 8. Diplomacy, alliances, trade

`diplomatic_offers(id, public_id, sender_country_id, receiver_country_id, type, terms_json,
status, expires_at, responded_at, created_at, idempotency_key)`.

`treaties(id, public_id, type, status ENUM('pending','active','expired','violated','terminated'),
terms_json, starts_at, expires_at, created_at)` + `treaty_parties(treaty_id, country_id, role
ENUM('proposer','acceptor','guarantor'), signed_at)`.

`treaty_violations(id, treaty_id, violator_country_id, kind, evidence_json, created_at)`.

`diplomatic_relations(country_a, country_b, value, status ENUM('neutral','friendly','tense','war'),
updated_at, PRIMARY KEY(country_a, country_b))` with `CHECK (country_a < country_b)` to avoid
duplicate pairs.

`alliances(id, public_id, name, tag, emblem_key, leader_country_id, doctrine, treasury_balance,
status, created_at)`; `alliance_members(alliance_id, country_id, role, joined_at, left_at,
PRIMARY KEY(alliance_id, country_id, joined_at))`; `alliance_applications`,
`alliance_treasury_grants(id, alliance_id, country_id, direction, amount, status, approvals_json)`.

Trade:

```sql
CREATE TABLE market_books (
  resource   ENUM('oil','energy','food','steel','aluminium','rare_minerals') NOT NULL PRIMARY KEY,
  last_price BIGINT UNSIGNED NOT NULL DEFAULT 0,
  version    BIGINT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB;

CREATE TABLE market_orders (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  country_id   SMALLINT UNSIGNED NOT NULL,
  resource     ENUM(...) NOT NULL,
  side         ENUM('buy','sell') NOT NULL,
  price        BIGINT UNSIGNED NOT NULL,        -- centi-IRU per whole unit
  quantity     BIGINT UNSIGNED NOT NULL,        -- milli-units
  filled       BIGINT UNSIGNED NOT NULL DEFAULT 0,
  status       ENUM('open','partial','filled','cancelled','expired') NOT NULL,
  created_at   DATETIME(3) NOT NULL,
  expires_at   DATETIME(3) NOT NULL,
  idempotency_key CHAR(36) NOT NULL,
  UNIQUE KEY uq_market_idem (idempotency_key),
  KEY idx_book (resource, side, status, price, created_at),
  KEY idx_market_country (country_id, status),
  CONSTRAINT ck_market_qty CHECK (filled <= quantity)
) ENGINE=InnoDB;
```

Matching locks `market_books` row for the resource, then walks the opposite side by
`(price, created_at)` with `FOR UPDATE`, writing `market_fills(order_id, counter_order_id, qty,
price, fee, created_at)`. Escrow is held in `treasuries.reserved` / `resource_balances.reserved` and
released by the same transaction. `market_candles(resource, bucket_start, open, high, low, close,
volume)` aggregated hourly by the sweep.

`trade_contracts` / `trade_contract_deliveries` for negotiated deals; each delivery writes ledger
rows. `trade_history` is a read projection.

---

## 9. Social, events, scheduling, idempotency

```sql
CREATE TABLE idempotency_records (
  key           CHAR(64) NOT NULL PRIMARY KEY,     -- HMAC(user, endpoint, client_key)
  user_id       BIGINT UNSIGNED NOT NULL,
  endpoint      VARCHAR(64) NOT NULL,
  request_hash  BINARY(32) NOT NULL,
  status_code   SMALLINT UNSIGNED NOT NULL,
  response_json JSON NOT NULL,
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at    DATETIME(3) NOT NULL,
  KEY idx_idem_expiry (expires_at)
) ENGINE=InnoDB;

CREATE TABLE scheduled_actions (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  kind         VARCHAR(32) NOT NULL,               -- 'construction.complete','operation.tick',...
  subject_type VARCHAR(24) NOT NULL,
  subject_id   BIGINT UNSIGNED NOT NULL,
  due_at       DATETIME(3) NOT NULL,
  status       ENUM('pending','running','done','retry','dead') NOT NULL DEFAULT 'pending',
  attempts     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  locked_by    VARCHAR(64) NULL,
  locked_at    DATETIME(3) NULL,
  payload_json JSON NULL,
  last_error   VARCHAR(500) NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_sched_due (status, due_at),
  KEY idx_sched_subject (subject_type, subject_id)
) ENGINE=InnoDB;

CREATE TABLE outbox_events (
  id           BINARY(16) NOT NULL PRIMARY KEY,
  topic        VARCHAR(32) NOT NULL,
  payload_json JSON NOT NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  published_at DATETIME(3) NULL,
  attempts     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  KEY idx_outbox_unpublished (published_at, created_at)
) ENGINE=InnoDB;

CREATE TABLE processed_messages (
  message_id   VARCHAR(64) NOT NULL PRIMARY KEY,
  consumer     VARCHAR(32) NOT NULL,
  processed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
```

`game_events(id, category, severity TINYINT, actor_country_id NULL, target_country_id NULL,
region_id NULL, template_key, payload_json, visibility ENUM('public','participants','alliance',
'admin'), created_at, KEY(category, created_at), KEY(actor, created_at))`.

`channel_sequences(channel VARCHAR(48) PRIMARY KEY, last_seq BIGINT UNSIGNED NOT NULL)` — sequence
authority for the realtime envelope, allocated in the same transaction as the event.

---

## 10. Administration

```sql
CREATE TABLE admin_users (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  email         VARCHAR(254) NOT NULL,
  display_name  VARCHAR(64) NOT NULL,
  password_hash VARBINARY(255) NOT NULL,
  totp_secret_enc VARBINARY(255) NULL,
  totp_confirmed_at DATETIME(3) NULL,
  role_id       SMALLINT UNSIGNED NOT NULL,
  status        ENUM('active','suspended','revoked') NOT NULL DEFAULT 'active',
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_login_at DATETIME(3) NULL,
  UNIQUE KEY uq_admin_email (email)
) ENGINE=InnoDB;

CREATE TABLE admin_audit_logs (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  admin_id      BIGINT UNSIGNED NOT NULL,
  action        VARCHAR(64) NOT NULL,
  target_type   VARCHAR(32) NOT NULL,
  target_id     VARCHAR(64) NULL,
  before_json   JSON NULL,
  after_json    JSON NULL,
  reason        VARCHAR(500) NOT NULL,
  request_id    BINARY(16) NOT NULL,
  result        ENUM('ok','denied','failed') NOT NULL,
  prev_hash     BINARY(32) NULL,
  row_hash      BINARY(32) NOT NULL,               -- SHA-256(prev_hash || canonical row)
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_audit_admin_time (admin_id, created_at),
  KEY idx_audit_target (target_type, target_id)
) ENGINE=InnoDB;
```

`row_hash` chains rows per day; a nightly verifier detects tampering. No `UPDATE`/`DELETE` grants on
this table for the application user.

`game_configuration(key VARCHAR(96) PRIMARY KEY, value_json, type, version, effective_at,
updated_by, updated_at, updated_reason)`, `configuration_versions(id, key, old_value, new_value,
version, actor_admin_id, reason, approval_id NULL, created_at)`, `configuration_approvals(id, key,
proposed_value, proposed_by, approved_by NULL, status, created_at)`.

`feature_flags(key, enabled, rollout_bp, updated_at)`. `admin_roles` / `admin_permissions` /
`admin_role_permissions` implement RBAC; permissions are string keys (`economy.write`,
`military.ops.read`, `config.approve`, `users.ban`, `world.pause`, …).

---

## 11. Critical transaction boundaries

| Operation | Tables locked / written | Invariant |
| --- | --- | --- |
| Claim country | `countries` (row), `country_ownership`, `ownership_history`, `country_state`, `treasuries`, `resource_balances`, `economic_policies`, event+outbox | exactly one owner; seeded exactly once |
| Build order | `treasuries`, `resource_balances`, `construction_orders`, ledgers, `scheduled_actions` | cost reserved before commit; no duplicate active order |
| Market fill | `market_books`, both `market_orders`, `market_fills`, both treasuries/balances, ledger | sum of fills ≤ quantities; escrow conserved |
| Budget day | `economic_policies`, `country_state`, `treasuries`, `budget_settlements`, `budget_lines`, ledger | unique `(country,date)`; balance equals ledger sum |
| Battle tick | `military_operations`, `operation_forces`, `military_units`, `battles`, `battle_events`, `regional_control` | one battle row per `(op, region, tick)`; unit committed once |
| Treaty accept | `diplomatic_offers` (FOR UPDATE), `treaties`, `treaty_parties`, event | status transition `pending→accepted` once |
| Admin config | `game_configuration`, `configuration_versions`, `admin_audit_logs` | version increments; audit row must exist |

All of the above run at `READ COMMITTED` with explicit `FOR UPDATE` on the aggregate root and a
3-attempt deadlock retry wrapper.

---

## 12. Indexing and query rules

- Every list endpoint has a bounded `LIMIT` (≤100) and a keyset cursor, never `OFFSET` on hot tables.
- Hot paths: `countries(status, continent)`, `market_orders(resource, side, status, price,
  created_at)`, `scheduled_actions(status, due_at)`, `notifications(user_id, read_at, created_at)`,
  `game_events(category, created_at)`, `financial_ledger(country_id, created_at)`.
- No `SELECT *` in repositories; explicit column lists so schema changes don't leak.
- No N+1: dashboard uses one "country snapshot" query joining state+treasury+balances, plus one
  alerts query and one operations query.
- Dashboards served from read models (`v_country_dashboard`) refreshed by the sweep, not from 12
  joins per request.

---

## 13. Growth, retention, archival

- `financial_ledger`, `resource_ledger`, `battle_events`, `game_events` are append-only and will be
  the largest tables. Partition by month (`PARTITION BY RANGE (TO_DAYS(created_at))`) once they
  exceed ~20M rows; archive partitions older than 12 months to R2 as compressed NDJSON, keeping
  aggregate monthly rows in `ledger_monthly_summary`.
- `notifications` older than 90 days are archived; `sessions` older than expiry are purged daily.
- `idempotency_records` expire after 7 days (sweep deletes).
- Chat messages: 180-day retention for global, 1-year for DMs unless reported (report evidence is
  retained until the case closes + 90 days).
- Backups: nightly full dump + binlog retention 7 days (provider permitting). Retention 30 days.

---

## 14. Seed and migration strategy

1. `0001_extensions` — charset/settings, `schema_migrations`.
2. `0002_identity` … `0012_ops` — one migration per domain, reviewable.
3. Seeds (idempotent, separate from migrations): `world_1`, 195 countries + reference stats +
   starting profiles, 14 building types, 48 technologies, 12 unit types, 6 market books, config
   defaults, event templates.
4. Region importer is a script, not a migration: reads geoBoundaries, dissolves, writes
   `country_regions` + geometry to R2, prints a checksum. Re-runnable; never overwrites manual
   admin edits without `--force`.
5. Every migration is tested in CI against a fresh MySQL 8.4 container **and** against a copy of the
   staging schema (`mysqldump --no-data`), to catch drift.
