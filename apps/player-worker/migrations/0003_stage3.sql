PRAGMA foreign_keys = ON;

-- Territorial regions (5 strategic regions per country)
CREATE TABLE IF NOT EXISTS country_regions (
  id INTEGER PRIMARY KEY,
  country_id INTEGER NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  name_fa TEXT NOT NULL,
  kind TEXT NOT NULL,
  control_country_id INTEGER,
  occupier_country_id INTEGER,
  control_bp INTEGER NOT NULL DEFAULT 10000,
  fortification INTEGER NOT NULL DEFAULT 0,
  UNIQUE (country_id, key)
);
CREATE INDEX IF NOT EXISTS idx_regions_country ON country_regions(country_id);

-- Military
CREATE TABLE IF NOT EXISTS military_units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  country_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0,
  readiness_bp INTEGER NOT NULL DEFAULT 7000,
  experience_bp INTEGER NOT NULL DEFAULT 0,
  UNIQUE (country_id, type)
);

CREATE TABLE IF NOT EXISTS wars (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  attacker_country_id INTEGER NOT NULL,
  defender_country_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  started_at TEXT NOT NULL,
  ended_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_war_active ON wars(attacker_country_id, defender_country_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS operations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  attacker_country_id INTEGER NOT NULL,
  defender_country_id INTEGER NOT NULL,
  region_id INTEGER NOT NULL,
  stance TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  control_start_bp INTEGER NOT NULL,
  control_bp INTEGER NOT NULL,
  ticks INTEGER NOT NULL DEFAULT 0,
  next_tick_at TEXT NOT NULL,
  seed TEXT NOT NULL,
  attacker_power INTEGER NOT NULL DEFAULT 0,
  defender_power INTEGER NOT NULL DEFAULT 0,
  attacker_losses INTEGER NOT NULL DEFAULT 0,
  defender_losses INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  attacker_decision TEXT,
  defender_decision TEXT,
  decision_tick INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_ops_status ON operations(status, next_tick_at);
CREATE INDEX IF NOT EXISTS idx_ops_attacker ON operations(attacker_country_id, status);

CREATE TABLE IF NOT EXISTS operation_units (
  operation_id INTEGER NOT NULL,
  unit_id INTEGER NOT NULL,
  committed INTEGER NOT NULL,
  PRIMARY KEY (operation_id, unit_id)
);

CREATE TABLE IF NOT EXISTS battle_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  operation_id INTEGER NOT NULL,
  tick INTEGER NOT NULL,
  attacker_power INTEGER NOT NULL,
  defender_power INTEGER NOT NULL,
  control_delta INTEGER NOT NULL,
  attacker_losses INTEGER NOT NULL,
  defender_losses INTEGER NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (operation_id, tick)
);

-- Diplomacy
CREATE TABLE IF NOT EXISTS diplomatic_offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  from_country_id INTEGER NOT NULL,
  to_country_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  terms_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  responded_at TEXT,
  idempotency_key TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_offers_to ON diplomatic_offers(to_country_id, status);

CREATE TABLE IF NOT EXISTS treaties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  a_country_id INTEGER NOT NULL,
  b_country_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  terms_json TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  expires_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_treaties_pair ON treaties(a_country_id, b_country_id, status);

-- Alliances
CREATE TABLE IF NOT EXISTS alliances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  tag TEXT NOT NULL UNIQUE,
  leader_country_id INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alliance_members (
  alliance_id INTEGER NOT NULL,
  country_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at TEXT NOT NULL,
  PRIMARY KEY (alliance_id, country_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_alliance_country ON alliance_members(country_id);

-- Notifications
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  severity INTEGER NOT NULL DEFAULT 1,
  title_fa TEXT NOT NULL,
  body_fa TEXT NOT NULL,
  link TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, read_at, created_at);

-- Daily accounting snapshot (money already accrues continuously)
CREATE TABLE IF NOT EXISTS budget_settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  country_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  revenue INTEGER NOT NULL,
  costs INTEGER NOT NULL,
  net INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (country_id, day)
);

ALTER TABLE country_state ADD COLUMN war_exhaustion_bp INTEGER NOT NULL DEFAULT 0;

INSERT OR IGNORE INTO config (key, value_json, updated_at, updated_by) VALUES
  ('world.paused', 'false', datetime('now'), 'seed'),
  ('world.pause.military', 'false', datetime('now'), 'seed'),
  ('world.pause.market', 'false', datetime('now'), 'seed'),
  ('world.pause.diplomacy', 'false', datetime('now'), 'seed');
