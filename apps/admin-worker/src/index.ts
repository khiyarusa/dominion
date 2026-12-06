import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { ZodError } from "zod";
import {
  aesDecrypt,
  aesEncrypt,
  hmacHex,
  KDF_ITERATIONS,
  newCsrf,
  newSessionToken,
  newTotpSecret,
  safeEqualHex,
  sessionId,
  sha256Hex,
  verifyTotp,
} from "@dominion/core";
import { z } from "zod";

interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  AUTH_PEPPER: string;
  SESSION_PEPPER: string;
  ADMIN_TOTP_KEY: string;
  ADMIN_BOOTSTRAP_TOKEN?: string;
}

type Admin = { id: number; email: string; username: string | null; display_name: string; role: string; status: string; totp_secret: string; mfa_required: number; mfa_confirmed: number; totp_pending: string | null };

const app = new Hono<{ Bindings: Env }>();
const now = () => new Date().toISOString();
const ok = (c: any, data: unknown, status = 200) => c.json({ ok: true, data }, status);
const fail = (c: any, error: string, status = 400) => c.json({ ok: false, error }, status);

app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Robots-Tag", "noindex, nofollow");
  c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  c.header("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if (c.req.path.startsWith("/api/")) c.header("Cache-Control", "no-store");
});

const secure = (u: string) => u.startsWith("https:");
const adminCookie = (u: string) => (secure(u) ? "__Host-dmn_admin" : "dmn_admin");

async function one<T>(db: D1Database, sql: string, ...args: unknown[]) {
  return (await db.prepare(sql).bind(...args).first<T>()) ?? null;
}
async function all<T>(db: D1Database, sql: string, ...args: unknown[]) {
  return (await db.prepare(sql).bind(...args).all<T>()).results ?? [];
}

async function adminSession(c: any): Promise<{ admin: Admin; csrf: string; mfaOk: boolean; sessionId: string } | null> {
  const token = getCookie(c, adminCookie(c.req.url)) ?? getCookie(c, "dmn_admin");
  if (!token) return null;
  const id = await sessionId(token);
  const row = await one<Admin & { csrf: string; expires_at: string; mfa_ok: number }>(
    c.env.DB,
    `SELECT a.id, a.email, a.username, a.display_name, a.role, a.status, a.totp_secret,
            a.mfa_required, a.mfa_confirmed, a.totp_pending, s.csrf, s.expires_at, s.mfa_ok
       FROM admin_sessions s JOIN admin_users a ON a.id = s.admin_id WHERE s.id = ?`,
    id,
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await c.env.DB.prepare("DELETE FROM admin_sessions WHERE id = ?").bind(id).run();
    return null;
  }
  if (row.status !== "active") return null;
  return { admin: row, csrf: row.csrf, mfaOk: row.mfa_ok === 1, sessionId: id };
}

const ROLE_PERMISSIONS: Record<string, string[]> = {
  super_admin: ["*"],
  game_director: ["world.write", "users.write", "events.write", "config.write", "moderation.write"],
  economy: ["config.write", "users.read"],
  military: ["world.write", "config.write"],
  diplomacy: ["config.write", "events.write"],
  moderator: ["moderation.write", "users.read"],
  support: ["users.read"],
  analyst: ["users.read", "audit.read"],
  tech: ["ops.write", "audit.read"],
};

function can(admin: Admin, permission?: string): boolean {
  if (!permission) return true;
  const perms = ROLE_PERMISSIONS[admin.role] ?? [];
  return perms.includes("*") || perms.includes(permission);
}

async function requireAdmin(c: any, allowPending = false, permission?: string) {
  const s = await adminSession(c);
  if (!s) throw new HTTPException(401, { message: "unauthenticated" });
  if (!allowPending && !s.mfaOk) throw new HTTPException(403, { message: "mfa_pending" });
  if (!can(s.admin, permission)) throw new HTTPException(403, { message: "forbidden" });
  const csrf = c.req.header("x-csrf") ?? "";
  if (c.req.method !== "GET" && !safeEqualHex(csrf, s.csrf)) throw new HTTPException(403, { message: "csrf_failed" });
  return s;
}

function auditRowHash(prev: string, adminId: number, action: string, target: string, detailJson: string, reason: string, stamp: string) {
  return sha256Hex(`${prev}|${adminId}|${action}|${target}|${detailJson}|${reason}|${stamp}`);
}

async function audit(db: D1Database, adminId: number, action: string, target: string, detail: unknown, reason: string) {
  const detailJson = JSON.stringify(detail);
  const stamp = now();
  const last = await one<{ row_hash: string }>(db, "SELECT row_hash FROM admin_audit WHERE row_hash IS NOT NULL ORDER BY id DESC LIMIT 1");
  const prev = last?.row_hash ?? "";
  const rowHash = await auditRowHash(prev, adminId, action, target, detailJson, reason, stamp);
  await db
    .prepare("INSERT INTO admin_audit (admin_id, action, target, detail_json, reason, created_at, prev_hash, row_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(adminId, action, target, detailJson, reason, stamp, prev || null, rowHash)
    .run();
}

/* ------------------------------------------------------------- bootstrap */

app.get("/api/setup/status", async (c) => {
  const row = await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM admin_users");
  return ok(c, { needsSetup: (row?.n ?? 0) === 0, tokenConfigured: Boolean(c.env.ADMIN_BOOTSTRAP_TOKEN) });
});

const setupSchema = z.object({
  token: z.string().min(16),
  email: z.string().email().max(200),
  username: z.string().regex(/^[a-zA-Z0-9_.-]{3,24}$/).optional(),
  displayName: z.string().min(2).max(48),
  salt: z.string().regex(/^[0-9a-f]{32}$/),
  iterations: z.number().int().min(100_000).max(1_200_000),
  authKey: z.string().regex(/^[0-9a-f]{64}$/),
  totpSecret: z.string().min(16).max(64).optional(),
  mfaRequired: z.boolean().optional(),
});

app.post("/api/setup", async (c) => {
  const existing = await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM admin_users");
  if ((existing?.n ?? 0) > 0) return fail(c, "already_initialized", 409);
  if (!c.env.ADMIN_BOOTSTRAP_TOKEN) return fail(c, "bootstrap_disabled", 503);
  const parsed = setupSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return fail(c, "invalid_input", 400);
  if (!safeEqualHex(parsed.data.token, c.env.ADMIN_BOOTSTRAP_TOKEN)) return fail(c, "invalid_token", 403);
  const authHash = await hmacHex(c.env.AUTH_PEPPER, `${parsed.data.salt}:${parsed.data.authKey}`);
  const wrapped = await aesEncrypt(c.env.ADMIN_TOTP_KEY, parsed.data.totpSecret ?? "");
  const username = (parsed.data.username ?? parsed.data.email.split("@")[0] ?? "admin").toLowerCase();
  await c.env.DB.prepare(
    `INSERT INTO admin_users (email, username, display_name, auth_hash, salt, kdf_iterations, role, totp_secret, mfa_required, mfa_confirmed, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'super_admin', ?, 1, 0, ?)`,
  )
    .bind(parsed.data.email.toLowerCase(), username, parsed.data.displayName, authHash, parsed.data.salt, parsed.data.iterations, wrapped, now())
    .run();
  return ok(c, { created: true, mfaPending: true }, 201);
});

/* ------------------------------------------------------------------ auth */

app.get("/api/auth/params", async (c) => {
  const login = ((c.req.query("login") ?? c.req.query("email") ?? "") as string).trim().toLowerCase();
  const row = login
    ? await one<{ salt: string; kdf_iterations: number; mfa_required: number; mfa_confirmed: number }>(
        c.env.DB,
        "SELECT salt, kdf_iterations, mfa_required, mfa_confirmed FROM admin_users WHERE email = ? OR username = ?",
        login,
        login,
      )
    : null;
  const salt = row?.salt ?? (await sha256Hex(`fake-admin:${c.env.AUTH_PEPPER}:${login}`)).slice(0, 32);
  return ok(c, { salt, iterations: row?.kdf_iterations ?? KDF_ITERATIONS, mfaRequired: row ? row.mfa_required === 1 : true, mfaEnrolled: row ? row.mfa_confirmed === 1 : false });
});

app.post("/api/auth/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  const schema = z.object({
    login: z.string().min(3).max(200),
    authKey: z.string().regex(/^[0-9a-f]{64}$/),
    totp: z.string().regex(/^\d{6}$/).optional(),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_input", 400);
  const email = parsed.data.login.trim().toLowerCase();
  // simple fixed-window limiter
  const bucket = Math.floor(Date.now() / 900_000);
  const key = `admin-login:${email}:${bucket}`;
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT OR IGNORE INTO rate_limits (key, count, window_start) VALUES (?, 0, ?)").bind(key, now()),
    c.env.DB.prepare("UPDATE rate_limits SET count = count + 1 WHERE key = ?").bind(key),
  ]);
  const rl = await one<{ count: number }>(c.env.DB, "SELECT count FROM rate_limits WHERE key = ?", key);
  if ((rl?.count ?? 0) > 10) return fail(c, "rate_limited", 429);

  const admin = await one<Admin & { auth_hash: string; salt: string }>(
    c.env.DB,
    "SELECT * FROM admin_users WHERE email = ? OR username = ?",
    email,
    email,
  );
  if (!admin || admin.status !== "active") return fail(c, "invalid_credentials", 401);
  const expected = await hmacHex(c.env.AUTH_PEPPER, `${admin.salt}:${parsed.data.authKey}`);
  if (!safeEqualHex(expected, admin.auth_hash)) return fail(c, "invalid_credentials", 401);

  let mfaOk = true;
  let mfaPending = false;
  if (admin.mfa_required === 1) {
    if (admin.mfa_confirmed === 1) {
      if (!parsed.data.totp) return fail(c, "totp_required", 401);
      let secret = "";
      try { secret = await aesDecrypt(c.env.ADMIN_TOTP_KEY, admin.totp_secret); } catch { return fail(c, "totp_broken", 500); }
      if (!(await verifyTotp(secret, parsed.data.totp))) return fail(c, "totp_invalid", 401);
    } else {
      mfaOk = false;
      mfaPending = true;
    }
  }

  const token = newSessionToken();
  const sid = await sessionId(token);
  const csrf = newCsrf();
  await c.env.DB.prepare("INSERT INTO admin_sessions (id, admin_id, csrf, created_at, expires_at, mfa_ok) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(sid, admin.id, csrf, now(), new Date(Date.now() + 12 * 3600_000).toISOString(), mfaOk ? 1 : 0)
    .run();
  await c.env.DB.prepare("UPDATE admin_users SET last_login_at = ? WHERE id = ?").bind(now(), admin.id).run();
  await audit(c.env.DB, admin.id, "auth.login", `admin:${admin.id}`, {}, "login");
  setCookie(c, adminCookie(c.req.url), token, { httpOnly: true, secure: secure(c.req.url), sameSite: "Strict", path: "/", maxAge: 43200 });
  return ok(c, { admin: { email: admin.email, username: admin.username, displayName: admin.display_name, role: admin.role, mfaRequired: admin.mfa_required === 1 }, csrf, mfaPending });
});

app.post("/api/auth/logout", async (c) => {
  const s = await adminSession(c);
  if (s) {
    const token = getCookie(c, adminCookie(c.req.url)) ?? getCookie(c, "dmn_admin");
    if (token) await c.env.DB.prepare("DELETE FROM admin_sessions WHERE id = ?").bind(await sessionId(token)).run();
  }
  deleteCookie(c, adminCookie(c.req.url), { path: "/" });
  deleteCookie(c, "dmn_admin", { path: "/" });
  return ok(c, { ok: true });
});

app.get("/api/me", async (c) => {
  const s = await adminSession(c);
  if (!s) return ok(c, { admin: null });
  return ok(c, {
    admin: { email: s.admin.email, username: s.admin.username, displayName: s.admin.display_name, role: s.admin.role, mfaRequired: s.admin.mfa_required === 1 },
    csrf: s.csrf,
    mfaPending: !s.mfaOk,
    mfaEnrolled: s.admin.mfa_confirmed === 1,
  });
});

/* -------------------------------------------------------------- overview */

app.get("/api/overview", async (c) => {
  await requireAdmin(c);
  const db = c.env.DB;
  const [users, owned, unowned, treasury, market, construction, research, audits] = await Promise.all([
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM users"),
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM countries WHERE status = 'owned'"),
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM countries WHERE owner_id IS NULL"),
    one<{ t: number }>(db, "SELECT COALESCE(SUM(treasury),0) AS t FROM country_state"),
    one<{ v: number; n: number }>(db, "SELECT COALESCE(SUM(quantity),0) AS v, COUNT(*) AS n FROM market_fills WHERE created_at >= ?", new Date(Date.now() - 86400_000).toISOString()),
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM construction_orders WHERE status = 'active'"),
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM research_projects WHERE status = 'active'"),
    all<{ id: number; action: string; target: string; reason: string; created_at: string }>(db, "SELECT id, action, target, reason, created_at FROM admin_audit ORDER BY id DESC LIMIT 8"),
  ]);
  return ok(c, {
    users: users?.n ?? 0,
    owned: owned?.n ?? 0,
    unowned: unowned?.n ?? 0,
    treasury: treasury?.t ?? 0,
    market24h: { volume: market?.v ?? 0, trades: market?.n ?? 0 },
    construction: construction?.n ?? 0,
    research: research?.n ?? 0,
    audits: audits,
  });
});

app.get("/api/users", async (c) => {
  await requireAdmin(c);
  const q = `%${(c.req.query("q") ?? "").slice(0, 40)}%`;
  const rows = await all<{ id: number; handle: string; display_name: string; status: string; created_at: string; country: string | null; treasury: number | null }>(
    c.env.DB,
    `SELECT u.id, u.handle, u.display_name, u.status, u.created_at, c.name_fa AS country, s.treasury
       FROM users u LEFT JOIN countries c ON c.owner_id = u.id LEFT JOIN country_state s ON s.country_id = c.id
      WHERE u.handle LIKE ? OR u.display_name LIKE ? ORDER BY u.id DESC LIMIT 100`,
    q,
    q,
  );
  return ok(c, { users: rows });
});

app.post("/api/users/:id/status", async (c) => {
  const s = await requireAdmin(c, false, "users.write");
  const body = await c.req.json().catch(() => null);
  const schema = z.object({ status: z.enum(["active", "restricted", "suspended", "banned"]), reason: z.string().min(5).max(300) });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_input", 400);
  const id = Number(c.req.param("id"));
  const target = await one<{ handle: string; status: string }>(c.env.DB, "SELECT handle, status FROM users WHERE id = ?", id);
  if (!target) return fail(c, "not_found", 404);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET status = ? WHERE id = ?").bind(parsed.data.status, id),
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
  ]);
  await audit(c.env.DB, s.admin.id, "user.status", `user:${id}`, { from: target.status, to: parsed.data.status, handle: target.handle }, parsed.data.reason);
  return ok(c, { updated: true });
});

app.get("/api/countries", async (c) => {
  await requireAdmin(c);
  const rows = await all<{ id: number; name_fa: string; iso2: string; gdp: number; status: string; owner: string | null; treasury: number | null; stability_bp: number | null }>(
    c.env.DB,
    `SELECT c.id, c.name_fa, c.iso2, c.gdp, s.economic_output, c.status, u.handle AS owner, s.treasury, s.stability_bp
       FROM countries c LEFT JOIN users u ON u.id = c.owner_id LEFT JOIN country_state s ON s.country_id = c.id
      WHERE c.status = 'owned' ORDER BY s.economic_output DESC LIMIT 200`,
  );
  return ok(c, { countries: rows });
});

app.get("/api/config", async (c) => {
  await requireAdmin(c);
  const rows = await all<{ key: string; value_json: string; updated_at: string; updated_by: string }>(c.env.DB, "SELECT * FROM config ORDER BY key");
  return ok(c, { config: rows.map((r) => ({ key: r.key, value: r.value_json, updatedAt: r.updated_at, updatedBy: r.updated_by })) });
});

const BOOL_KEYS = new Set(["world.paused", "world.pause.military", "world.pause.market", "world.pause.diplomacy"]);
const NUM_LIMITS: Record<string, [number, number]> = {
  "market.fee_bp": [0, 1000],
  "economy.tax.default_bp": [500, 4500],
};

app.post("/api/config", async (c) => {
  const s = await requireAdmin(c, false, "config.write");
  const body = await c.req.json().catch(() => null);
  const schema = z.object({ key: z.string().min(3).max(96), value: z.number().int(), reason: z.string().min(5).max(300) });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_input", 400);
  const stored = BOOL_KEYS.has(parsed.data.key)
    ? (parsed.data.value === 1 ? "true" : "false")
    : String(parsed.data.value);
  if (!BOOL_KEYS.has(parsed.data.key)) {
    const limits = NUM_LIMITS[parsed.data.key];
    if (!limits) return fail(c, "unknown_key", 404);
    const [lo, hi] = limits;
    if (parsed.data.value < lo || parsed.data.value > hi) return fail(c, "out_of_range", 400);
  }
  const prev = await one<{ value_json: string }>(c.env.DB, "SELECT value_json FROM config WHERE key = ?", parsed.data.key);
  if (!prev) return fail(c, "unknown_key", 404);
  await c.env.DB.prepare("UPDATE config SET value_json = ?, updated_at = ?, updated_by = ? WHERE key = ?")
    .bind(stored, now(), s.admin.email, parsed.data.key)
    .run();
  await audit(c.env.DB, s.admin.id, "config.update", `config:${parsed.data.key}`, { from: prev.value_json, to: stored }, parsed.data.reason);
  return ok(c, { updated: true });
});

app.get("/api/world", async (c) => {
  await requireAdmin(c);
  const db = c.env.DB;
  const flags = await all<{ key: string; value_json: string }>(db, "SELECT key, value_json FROM config WHERE key LIKE 'world.pause%' OR key = 'world.paused'");
  const ops = await all<any>(
    db,
    `SELECT o.id, o.status, o.stance, o.ticks, o.control_bp, o.next_tick_at,
            a.name_fa AS attacker, d.name_fa AS defender, r.name_fa AS region
       FROM operations o JOIN countries a ON a.id = o.attacker_country_id JOIN countries d ON d.id = o.defender_country_id
       JOIN country_regions r ON r.id = o.region_id
      WHERE o.status = 'active' ORDER BY o.id DESC LIMIT 50`,
  );
  const last = await one<{ day: string; n: number }>(db, "SELECT day, COUNT(*) AS n FROM budget_settlements GROUP BY day ORDER BY day DESC LIMIT 1");
  return ok(c, { flags, operations: ops, lastSettlement: last });
});

app.post("/api/world/pause", async (c) => {
  const s = await requireAdmin(c, false, "world.write");
  const body = await c.req.json().catch(() => null);
  const schema = z.object({
    scope: z.enum(["all", "military", "market", "diplomacy"]),
    paused: z.boolean(),
    reason: z.string().min(5).max(300),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_input", 400);
  const key = parsed.data.scope === "all" ? "world.paused" : `world.pause.${parsed.data.scope}`;
  const prev = await one<{ value_json: string }>(c.env.DB, "SELECT value_json FROM config WHERE key = ?", key);
  if (!prev) return fail(c, "unknown_key", 404);
  await c.env.DB.prepare("UPDATE config SET value_json = ?, updated_at = ?, updated_by = ? WHERE key = ?")
    .bind(parsed.data.paused ? "true" : "false", now(), s.admin.email, key)
    .run();
  await audit(c.env.DB, s.admin.id, "world.pause", `config:${key}`, { from: prev.value_json, to: parsed.data.paused }, parsed.data.reason);
  return ok(c, { key, paused: parsed.data.paused });
});

app.get("/api/reconcile", async (c) => {
  await requireAdmin(c);
  const db = c.env.DB;
  const ledger = await all<any>(
    db,
    `SELECT s.country_id, s.treasury, COALESCE(SUM(CASE f.direction WHEN 'credit' THEN f.amount ELSE -f.amount END),0) AS ledger
       FROM country_state s LEFT JOIN financial_ledger f ON f.country_id = s.country_id
      GROUP BY s.country_id
     HAVING s.treasury != COALESCE(SUM(CASE f.direction WHEN 'credit' THEN f.amount ELSE -f.amount END),0)
      LIMIT 20`,
  );
  const counts = await Promise.all([
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM countries WHERE status = 'owned' AND owner_id IS NULL"),
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM countries WHERE status != 'owned' AND owner_id IS NOT NULL"),
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM country_state s JOIN countries c ON c.id = s.country_id WHERE c.owner_id IS NULL"),
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM military_units u JOIN countries c ON c.id = u.country_id WHERE c.owner_id IS NULL AND u.quantity > 0"),
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM ownership_history o JOIN countries c ON c.id = o.country_id WHERE o.ended_at IS NULL AND (c.owner_id IS NULL OR c.owner_id != o.user_id)"),
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM market_orders WHERE filled > quantity"),
    one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM market_orders o WHERE o.filled != (SELECT COALESCE(SUM(quantity),0) FROM market_fills f WHERE f.buy_order_id = o.id OR f.sell_order_id = o.id)`),
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM country_regions WHERE control_bp < 0 OR control_bp > 10000"),
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM operations o LEFT JOIN country_regions r ON r.id = o.region_id WHERE o.status = 'active' AND r.id IS NULL"),
  ]);
  const [ownedNoOwner, unownedWithOwner, stateForUnowned, unitsForUnowned, tenure, marketFilled, fillSum, regionBounds, orphanOps] = counts;
  const checks = [
    { key: "ledger_vs_treasury", fa: "تطابق دفتر مالی با خزانه", ok: ledger.length === 0, count: ledger.length, sample: ledger },
    { key: "owned_without_owner", fa: "کشور فعال بدون مالک", ok: (ownedNoOwner?.n ?? 0) === 0, count: ownedNoOwner?.n ?? 0 },
    { key: "unowned_with_owner", fa: "کشور غیرفعال با مالک", ok: (unownedWithOwner?.n ?? 0) === 0, count: unownedWithOwner?.n ?? 0 },
    { key: "state_for_unowned", fa: "وضعیت اقتصادی برای کشور خاموش", ok: (stateForUnowned?.n ?? 0) === 0, count: stateForUnowned?.n ?? 0 },
    { key: "units_for_unowned", fa: "ارتش برای کشور خاموش", ok: (unitsForUnowned?.n ?? 0) === 0, count: unitsForUnowned?.n ?? 0 },
    { key: "open_tenure", fa: "تطابق سابقه مالکیت", ok: (tenure?.n ?? 0) === 0, count: tenure?.n ?? 0 },
    { key: "market_filled", fa: "سفارش بیش از مقدار", ok: (marketFilled?.n ?? 0) === 0, count: marketFilled?.n ?? 0 },
    { key: "market_fill_sum", fa: "تطابق پر شدن سفارش با معاملات", ok: (fillSum?.n ?? 0) === 0, count: fillSum?.n ?? 0 },
    { key: "region_bounds", fa: "محدوده کنترل مناطق", ok: (regionBounds?.n ?? 0) === 0, count: regionBounds?.n ?? 0 },
    { key: "orphan_operations", fa: "عملیات بدون منطقه", ok: (orphanOps?.n ?? 0) === 0, count: orphanOps?.n ?? 0 },
  ];
  const failed = checks.filter((x) => !x.ok);
  return ok(c, { ok: failed.length === 0, checks, failed: failed.length, at: now() });
});

app.get("/api/analytics", async (c) => {
  await requireAdmin(c);
  const db = c.env.DB;
  const since = new Date(Date.now() - 7 * 86400_000).toISOString();
  const [signups, owned, treasury, trade, battles, treaties, messages, top, active] = await Promise.all([
    all<{ day: string; n: number }>(db, "SELECT substr(created_at,1,10) AS day, COUNT(*) AS n FROM users WHERE created_at >= ? GROUP BY day ORDER BY day", since),
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM countries WHERE status = 'owned'"),
    one<{ t: number }>(db, "SELECT COALESCE(SUM(treasury),0) AS t FROM country_state"),
    one<{ v: number; n: number }>(db, "SELECT COALESCE(SUM(quantity),0) AS v, COUNT(*) AS n FROM market_fills WHERE created_at >= ?", new Date(Date.now() - 86400_000).toISOString()),
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM battle_logs WHERE created_at >= ?", new Date(Date.now() - 86400_000).toISOString()),
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM treaties WHERE status = 'active'"),
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM messages WHERE deleted_at IS NULL AND created_at >= ?", new Date(Date.now() - 86400_000).toISOString()),
    all<{ id: number; name_fa: string; iso2: string; gdp: number; owner: string | null; treasury: number | null }>(
      db,
      `SELECT c.id, c.name_fa, c.iso2, c.gdp, u.handle AS owner, s.treasury
         FROM countries c LEFT JOIN users u ON u.id = c.owner_id LEFT JOIN country_state s ON s.country_id = c.id
        WHERE c.status = 'owned' ORDER BY c.gdp DESC LIMIT 10`,
    ),
    one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM users WHERE last_seen_at >= ?", new Date(Date.now() - 86400_000).toISOString()),
  ]);
  return ok(c, {
    signups,
    owned: owned?.n ?? 0,
    active24h: active?.n ?? 0,
    treasury: treasury?.t ?? 0,
    trade24h: trade ?? { v: 0, n: 0 },
    battles24h: battles?.n ?? 0,
    treaties: treaties?.n ?? 0,
    messages24h: messages?.n ?? 0,
    top,
  });
});

app.post("/api/announce", async (c) => {
  const s = await requireAdmin(c, false, "events.write");
  const body = await c.req.json().catch(() => null);
  const schema = z.object({ title: z.string().min(3).max(80), body: z.string().min(3).max(600), audience: z.enum(["all", "owned"]) });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_input", 400);
  const db = c.env.DB;
  const users = parsed.data.audience === "all"
    ? await all<{ id: number }>(db, "SELECT id FROM users WHERE status = 'active'")
    : await all<{ id: number }>(db, "SELECT owner_id AS id FROM countries WHERE status = 'owned' AND owner_id IS NOT NULL");
  const stamp = now();
  if (users.length) {
    const stmts = users.map((u) =>
      db.prepare("INSERT INTO notifications (user_id, kind, severity, title_fa, body_fa, link, created_at) VALUES (?, 'announcement', 2, ?, ?, 'dashboard', ?)")
        .bind(u.id, parsed.data.title, parsed.data.body, stamp),
    );
    await db.batch(stmts);
  }
  await db.prepare(
    `INSERT INTO game_events (category, severity, template_key, payload_json, visibility, created_at)
     VALUES ('world', 2, 'admin.announcement', ?, 'public', ?)`,
  ).bind(JSON.stringify({ title: parsed.data.title, body: parsed.data.body }), stamp).run();
  await db.prepare("INSERT INTO announcements (title, body, audience, created_by, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(parsed.data.title, parsed.data.body, parsed.data.audience, s.admin.id, stamp).run();
  await audit(db, s.admin.id, "world.announce", `audience:${parsed.data.audience}`, { recipients: users.length }, parsed.data.title);
  return ok(c, { recipients: users.length });
});

app.get("/api/users/:id", async (c) => {
  await requireAdmin(c);
  const id = Number(c.req.param("id"));
  const user = await one<any>(c.env.DB, "SELECT id, handle, display_name, status, reputation, created_at, last_seen_at FROM users WHERE id = ?", id);
  if (!user) return fail(c, "not_found", 404);
  const country = await one<any>(c.env.DB, "SELECT id, name_fa, iso2, gdp, code FROM countries WHERE owner_id = ?", id);
  const state = country ? await one<any>(c.env.DB, "SELECT treasury, stability_bp, satisfaction_bp, war_exhaustion_bp FROM country_state WHERE country_id = ?", country.id) : null;
  const sessions = await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?", id);
  const ledger = await one<{ credit: number; debit: number }>(
    c.env.DB,
    "SELECT COALESCE(SUM(CASE direction WHEN 'credit' THEN amount ELSE 0 END),0) AS credit, COALESCE(SUM(CASE direction WHEN 'debit' THEN amount ELSE 0 END),0) AS debit FROM financial_ledger WHERE country_id = ?",
    country?.id ?? 0,
  );
  const reports = await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM player_reports WHERE target_user_id = ?", id);
  return ok(c, {
    user,
    country,
    state,
    sessions: sessions?.n ?? 0,
    ledger: ledger ?? { credit: 0, debit: 0 },
    reports: reports?.n ?? 0,
  });
});

app.post("/api/users/:id/sessions/revoke", async (c) => {
  const s = await requireAdmin(c, false, "users.write");
  const id = Number(c.req.param("id"));
  await c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id).run();
  await audit(c.env.DB, s.admin.id, "user.sessions_revoke", `user:${id}`, {}, "revoke sessions");
  return ok(c, { revoked: true });
});

app.get("/api/countries/:id", async (c) => {
  await requireAdmin(c);
  const id = Number(c.req.param("id"));
  const country = await one<any>(c.env.DB, "SELECT c.*, u.handle AS owner FROM countries c LEFT JOIN users u ON u.id = c.owner_id WHERE c.id = ?", id);
  if (!country) return fail(c, "not_found", 404);
  const state = await one<any>(c.env.DB, "SELECT * FROM country_state WHERE country_id = ?", id).catch(() => null);
  const regions = await all<any>(c.env.DB, "SELECT name_fa, kind, control_bp, occupier_country_id FROM country_regions WHERE country_id = ? ORDER BY id", id);
  const units = await one<{ qty: number; readiness: number }>(c.env.DB, "SELECT COALESCE(SUM(quantity),0) AS qty, COALESCE(AVG(readiness_bp),0) AS readiness FROM military_units WHERE country_id = ?", id);
  const buildings = await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM buildings WHERE country_id = ? AND level > 0", id);
  return ok(c, { country, state: state ?? null, regions, army: units ?? { qty: 0, readiness: 0 }, buildings: buildings?.n ?? 0 });
});

app.post("/api/countries/:id/adjust", async (c) => {
  const s = await requireAdmin(c, false, "config.write");
  const body = await c.req.json().catch(() => null);
  const schema = z.object({
    direction: z.enum(["credit", "debit"]),
    amount: z.number().int().positive().max(1_000_000_000_000),
    reason: z.string().min(5).max(300),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_input", 400);
  const id = Number(c.req.param("id"));
  const state = await one<{ treasury: number }>(c.env.DB, "SELECT treasury FROM country_state WHERE country_id = ?", id);
  if (!state) return fail(c, "state_not_found", 404);
  if (parsed.data.direction === "debit" && state.treasury < parsed.data.amount) return fail(c, "insufficient_funds", 400);
  const delta = parsed.data.direction === "credit" ? parsed.data.amount : -parsed.data.amount;
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE country_state SET treasury = treasury + ? WHERE country_id = ?").bind(delta, id),
    c.env.DB.prepare("INSERT INTO financial_ledger (country_id, account, direction, amount, reason, created_at) VALUES (?, 'admin_adjustment', ?, ?, 'admin.adjustment', ?)")
      .bind(id, parsed.data.direction, parsed.data.amount, now()),
  ]);
  await audit(c.env.DB, s.admin.id, "economy.adjust", `country:${id}`, { direction: parsed.data.direction, amount: parsed.data.amount }, parsed.data.reason);
  return ok(c, { treasury: state.treasury + delta });
});

app.get("/api/operations", async (c) => {
  await requireAdmin(c);
  const rows = await all<any>(
    c.env.DB,
    `SELECT o.id, o.status, o.stance, o.ticks, o.control_bp, o.control_start_bp, o.next_tick_at, o.started_at,
            a.name_fa AS attacker, d.name_fa AS defender, r.name_fa AS region
       FROM operations o JOIN countries a ON a.id = o.attacker_country_id JOIN countries d ON d.id = o.defender_country_id
       JOIN country_regions r ON r.id = o.region_id
      ORDER BY o.id DESC LIMIT 60`,
  );
  return ok(c, { operations: rows });
});

app.get("/api/security", async (c) => {
  const s = await requireAdmin(c);
  const admins = await all<any>(c.env.DB, "SELECT id, email, username, display_name, role, status, mfa_required, last_login_at, created_at FROM admin_users ORDER BY id");
  const sessions = await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM admin_sessions WHERE expires_at > ?", now());
  return ok(c, { admins, sessions: sessions?.n ?? 0, me: s.admin.id });
});

app.post("/api/auth/password", async (c) => {
  const s = await requireAdmin(c);
  const body = await c.req.json().catch(() => null);
  const schema = z.object({
    currentKey: z.string().regex(/^[0-9a-f]{64}$/),
    salt: z.string().regex(/^[0-9a-f]{32}$/),
    iterations: z.number().int().min(100_000).max(1_200_000),
    authKey: z.string().regex(/^[0-9a-f]{64}$/),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_input", 400);
  const row = await one<{ auth_hash: string; salt: string }>(c.env.DB, "SELECT auth_hash, salt FROM admin_users WHERE id = ?", s.admin.id);
  if (!row) return fail(c, "not_found", 404);
  const currentHash = await hmacHex(c.env.AUTH_PEPPER, `${row.salt}:${parsed.data.currentKey}`);
  if (!safeEqualHex(currentHash, row.auth_hash)) return fail(c, "invalid_credentials", 401);
  const nextHash = await hmacHex(c.env.AUTH_PEPPER, `${parsed.data.salt}:${parsed.data.authKey}`);
  await c.env.DB.prepare("UPDATE admin_users SET auth_hash = ?, salt = ?, kdf_iterations = ? WHERE id = ?")
    .bind(nextHash, parsed.data.salt, parsed.data.iterations, s.admin.id)
    .run();
  await audit(c.env.DB, s.admin.id, "auth.password_change", `admin:${s.admin.id}`, {}, "password change");
  return ok(c, { changed: true });
});

app.post("/api/auth/mfa/init", async (c) => {
  const s = await requireAdmin(c, true);
  if (s.admin.mfa_required === 1 && s.admin.mfa_confirmed === 1) return fail(c, "mfa_already_enabled", 409);
  const secret = newTotpSecret();
  await c.env.DB.prepare("UPDATE admin_users SET totp_pending = ? WHERE id = ?")
    .bind(await aesEncrypt(c.env.ADMIN_TOTP_KEY, secret), s.admin.id)
    .run();
  const uri = `otpauth://totp/DOMINION:${encodeURIComponent(s.admin.email)}?secret=${secret}&issuer=DOMINION&algorithm=SHA1&digits=6&period=30`;
  await audit(c.env.DB, s.admin.id, "auth.mfa_init", `admin:${s.admin.id}`, {}, "mfa init");
  return ok(c, { secret, uri });
});

app.post("/api/auth/mfa/confirm", async (c) => {
  const s = await requireAdmin(c, true);
  const body = await c.req.json().catch(() => null);
  const code = String(body?.code ?? "");
  const row = await one<{ totp_pending: string | null }>(c.env.DB, "SELECT totp_pending FROM admin_users WHERE id = ?", s.admin.id);
  if (!row?.totp_pending) return fail(c, "mfa_not_started", 409);
  const secret = await aesDecrypt(c.env.ADMIN_TOTP_KEY, row.totp_pending);
  if (!(await verifyTotp(secret, code))) return fail(c, "totp_invalid", 401);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE admin_users SET totp_secret = totp_pending, totp_pending = NULL, mfa_required = 1, mfa_confirmed = 1 WHERE id = ?").bind(s.admin.id),
    c.env.DB.prepare("UPDATE admin_sessions SET mfa_ok = 1 WHERE id = ?").bind(s.sessionId),
  ]);
  await audit(c.env.DB, s.admin.id, "auth.mfa_enable", `admin:${s.admin.id}`, {}, "mfa enable");
  return ok(c, { enabled: true });
});

app.post("/api/auth/mfa/disable", async (c) => {
  const s = await requireAdmin(c, false);
  const body = await c.req.json().catch(() => null);
  const code = String(body?.code ?? "");
  const row = await one<{ totp_secret: string }>(c.env.DB, "SELECT totp_secret FROM admin_users WHERE id = ?", s.admin.id);
  if (!row) return fail(c, "not_found", 404);
  const secret = await aesDecrypt(c.env.ADMIN_TOTP_KEY, row.totp_secret);
  if (!(await verifyTotp(secret, code))) return fail(c, "totp_invalid", 401);
  await c.env.DB.prepare("UPDATE admin_users SET mfa_required = 0 WHERE id = ?").bind(s.admin.id).run();
  await audit(c.env.DB, s.admin.id, "auth.mfa_disable", `admin:${s.admin.id}`, {}, "mfa disable");
  return ok(c, { enabled: false });
});

app.get("/api/reports", async (c) => {
  await requireAdmin(c);
  const rows = await all<any>(
    c.env.DB,
    `SELECT r.*, u.handle AS reporter, t.handle AS target, m.body AS message
       FROM player_reports r JOIN users u ON u.id = r.reporter_user_id JOIN users t ON t.id = r.target_user_id
       LEFT JOIN messages m ON m.id = r.message_id
      ORDER BY CASE r.status WHEN 'open' THEN 0 ELSE 1 END, r.id DESC LIMIT 100`,
  );
  return ok(c, { reports: rows });
});

app.post("/api/reports/:id/resolve", async (c) => {
  const s = await requireAdmin(c, false, "moderation.write");
  const body = await c.req.json().catch(() => null);
  const schema = z.object({ action: z.enum(["resolved", "dismissed"]), note: z.string().max(300).optional() });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_input", 400);
  const id = Number(c.req.param("id"));
  await c.env.DB.prepare("UPDATE player_reports SET status = ?, resolved_by = ?, resolution = ? WHERE id = ?")
    .bind(parsed.data.action, s.admin.id, parsed.data.note ?? null, id)
    .run();
  await audit(c.env.DB, s.admin.id, "moderation.report", `report:${id}`, { action: parsed.data.action }, parsed.data.note ?? "moderation");
  return ok(c, { resolved: true });
});

app.get("/api/chat", async (c) => {
  await requireAdmin(c);
  const rows = await all<any>(
    c.env.DB,
    `SELECT m.id, m.body, m.created_at, m.deleted_at, u.handle, c.name_fa AS country
       FROM messages m JOIN users u ON u.id = m.user_id LEFT JOIN countries c ON c.owner_id = u.id
      WHERE m.conversation_id = (SELECT id FROM conversations WHERE key = 'global')
      ORDER BY m.id DESC LIMIT 60`,
  );
  return ok(c, { messages: rows });
});

app.post("/api/chat/:id/delete", async (c) => {
  const s = await requireAdmin(c, false, "moderation.write");
  const body = await c.req.json().catch(() => null);
  const reason = String(body?.reason ?? "moderation");
  const id = Number(c.req.param("id"));
  await c.env.DB.prepare("UPDATE messages SET deleted_at = ?, deleted_by = ? WHERE id = ?").bind(now(), s.admin.id, id).run();
  await audit(c.env.DB, s.admin.id, "moderation.message_delete", `message:${id}`, {}, reason);
  return ok(c, { deleted: true });
});

app.get("/api/audit/verify", async (c) => {
  await requireAdmin(c, false, "audit.read");
  const rows = await all<{ id: number; admin_id: number; action: string; target: string; detail_json: string; reason: string; created_at: string; prev_hash: string | null; row_hash: string }>(
    c.env.DB,
    "SELECT id, admin_id, action, target, detail_json, reason, created_at, prev_hash, row_hash FROM admin_audit WHERE row_hash IS NOT NULL ORDER BY id ASC LIMIT 5000",
  );
  let prev = "";
  let broken = 0;
  for (const row of rows) {
    const expected = await auditRowHash(prev, row.admin_id, row.action, row.target ?? "", row.detail_json, row.reason, row.created_at);
    if (expected !== row.row_hash || (row.prev_hash ?? "") !== prev) broken++;
    prev = row.row_hash;
  }
  return ok(c, { checked: rows.length, broken, ok: broken === 0 });
});

app.get("/api/audit", async (c) => {
  await requireAdmin(c);
  const rows = await all<{ id: number; admin_id: number; action: string; target: string; detail_json: string; reason: string; created_at: string; email: string }>(
    c.env.DB,
    `SELECT a.*, u.email FROM admin_audit a JOIN admin_users u ON u.id = a.admin_id ORDER BY a.id DESC LIMIT 100`,
  );
  return ok(c, { audit: rows });
});

/* --------------------------------------------------------------- plumbing */

app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) return c.json({ ok: false, error: "not_found" }, 404);
  return c.env.ASSETS.fetch(c.req.raw);
});

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ ok: false, error: err.message }, err.status);
  if (err instanceof ZodError) return c.json({ ok: false, error: "invalid_input" }, 400);
  console.error(JSON.stringify({ level: "error", path: c.req.path, message: err instanceof Error ? err.message : String(err) }));
  return c.json({ ok: false, error: "internal_error" }, 500);
});

export default app;
