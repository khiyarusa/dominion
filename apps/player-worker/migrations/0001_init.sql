PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  handle TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  auth_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  kdf_iterations INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  reputation INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_seen_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS countries (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  iso2 TEXT NOT NULL,
  name_fa TEXT NOT NULL,
  name_en TEXT NOT NULL,
  continent TEXT NOT NULL,
  population INTEGER NOT NULL,
  gdp INTEGER NOT NULL,
  profile_json TEXT NOT NULL,
  owner_id INTEGER UNIQUE REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'unowned',
  claimed_at TEXT,
  version INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_countries_status ON countries(status, continent);

CREATE TABLE IF NOT EXISTS country_state (
  country_id INTEGER PRIMARY KEY REFERENCES countries(id) ON DELETE CASCADE,
  treasury INTEGER NOT NULL,
  debt INTEGER NOT NULL DEFAULT 0,
  stability_bp INTEGER NOT NULL DEFAULT 6000,
  satisfaction_bp INTEGER NOT NULL DEFAULT 6000,
  tax_bp INTEGER NOT NULL DEFAULT 1800,
  inflation_bp INTEGER NOT NULL DEFAULT 200,
  fx_bp INTEGER NOT NULL DEFAULT 10000,
  last_settled_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS country_resources (
  country_id INTEGER NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
  resource TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (country_id, resource)
);

CREATE TABLE IF NOT EXISTS ownership_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  country_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  end_reason TEXT
);

CREATE TABLE IF NOT EXISTS buildings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  country_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 0,
  UNIQUE (country_id, key)
);

CREATE TABLE IF NOT EXISTS construction_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  country_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  target_level INTEGER NOT NULL,
  cost_money INTEGER NOT NULL,
  cost_steel INTEGER NOT NULL,
  cost_rare INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  complete_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  idempotency_key TEXT UNIQUE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_construction_active ON construction_orders(country_id, key) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS research_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  country_id INTEGER NOT NULL,
  tech_key TEXT NOT NULL,
  cost_money INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  complete_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  idempotency_key TEXT UNIQUE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_research_active ON research_projects(country_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS uq_research_done ON research_projects(country_id, tech_key) WHERE status = 'done';

CREATE TABLE IF NOT EXISTS country_techs (
  country_id INTEGER NOT NULL,
  tech_key TEXT NOT NULL,
  unlocked_at TEXT NOT NULL,
  PRIMARY KEY (country_id, tech_key)
);

CREATE TABLE IF NOT EXISTS financial_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  country_id INTEGER NOT NULL,
  account TEXT NOT NULL,
  direction TEXT NOT NULL,
  amount INTEGER NOT NULL,
  reason TEXT NOT NULL,
  ref_type TEXT,
  ref_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fin_country ON financial_ledger(country_id, created_at);

CREATE TABLE IF NOT EXISTS resource_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  country_id INTEGER NOT NULL,
  resource TEXT NOT NULL,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_res_country ON resource_ledger(country_id, created_at);

CREATE TABLE IF NOT EXISTS market_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  country_id INTEGER NOT NULL,
  resource TEXT NOT NULL,
  side TEXT NOT NULL,
  price INTEGER NOT NULL,
  quantity INTEGER NOT NULL,
  filled INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_market_book ON market_orders(resource, side, status, price, created_at);
CREATE INDEX IF NOT EXISTS idx_market_country ON market_orders(country_id, status);

CREATE TABLE IF NOT EXISTS market_fills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  resource TEXT NOT NULL,
  buy_order_id INTEGER NOT NULL,
  sell_order_id INTEGER NOT NULL,
  price INTEGER NOT NULL,
  quantity INTEGER NOT NULL,
  fee INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS market_locks (
  resource TEXT PRIMARY KEY,
  holder TEXT,
  expires_at TEXT
);

CREATE TABLE IF NOT EXISTS game_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  severity INTEGER NOT NULL DEFAULT 1,
  actor_country_id INTEGER,
  target_country_id INTEGER,
  template_key TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'public',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_cat ON game_events(category, created_at);

CREATE TABLE IF NOT EXISTS idempotency (
  key TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  status_code INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  auth_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  kdf_iterations INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'super_admin',
  totp_secret TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  id TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL,
  csrf TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  detail_json TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS config (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start TEXT NOT NULL
);

INSERT OR IGNORE INTO market_locks (resource, holder, expires_at) VALUES
  ('oil', NULL, NULL), ('energy', NULL, NULL), ('food', NULL, NULL),
  ('steel', NULL, NULL), ('aluminium', NULL, NULL), ('rare_minerals', NULL, NULL);
