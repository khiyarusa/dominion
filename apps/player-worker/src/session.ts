import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { newCsrf, newSessionToken, safeEqualHex, sessionId } from "@dominion/core";
import { one, run, type Env, type SessionRow, type UserRow } from "./db.js";

export type Vars = { user: UserRow; session: SessionRow };
export type App = { Bindings: Env; Variables: Vars };

const THIRTY_DAYS = 60 * 60 * 24 * 30;
const secure = (url: string) => url.startsWith("https:");
export const cookieName = (url: string) => (secure(url) ? "__Host-dmn_sid" : "dmn_sid");

export async function loadSession(c: Context<App>): Promise<{ user: UserRow; session: SessionRow } | null> {
  const url = c.req.url;
  const token = getCookie(c, cookieName(url)) ?? getCookie(c, "dmn_sid");
  if (!token) return null;
  const id = await sessionId(token);
  const row = await one<UserRow & { session_id: string; csrf: string; session_created: string; expires_at: string }>(
    c.env.DB,
    `SELECT s.id AS session_id, s.csrf, s.created_at AS session_created, s.expires_at,
            u.id, u.public_id, u.handle, u.display_name, u.auth_hash, u.salt, u.kdf_iterations,
            u.status, u.reputation, u.created_at, u.last_seen_at, u.tutorial_done
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ?`,
    id,
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await run(c.env.DB, "DELETE FROM sessions WHERE id = ?", id);
    return null;
  }
  if (row.status !== "active") throw new HTTPException(403, { message: "account_restricted" });
  const session: SessionRow = {
    id: row.session_id,
    user_id: row.id,
    csrf: row.csrf,
    created_at: row.session_created,
    expires_at: row.expires_at,
  };
  const user: UserRow = {
    id: row.id,
    public_id: row.public_id,
    handle: row.handle,
    display_name: row.display_name,
    auth_hash: row.auth_hash,
    salt: row.salt,
    kdf_iterations: row.kdf_iterations,
    status: row.status,
    reputation: row.reputation,
    created_at: row.created_at,
    last_seen_at: row.last_seen_at,
    tutorial_done: row.tutorial_done ?? 0,
  };
  return { user, session };
}

export async function requireUser(c: Context<App>): Promise<{ user: UserRow; session: SessionRow }> {
  const s = await loadSession(c);
  if (!s) throw new HTTPException(401, { message: "unauthenticated" });
  return s;
}

export async function createSession(c: Context<App>, userId: number): Promise<string> {
  const token = newSessionToken();
  const id = await sessionId(token);
  const csrf = newCsrf();
  const now = Date.now();
  await run(
    c.env.DB,
    `INSERT INTO sessions (id, user_id, csrf, created_at, expires_at, user_agent)
     VALUES (?, ?, ?, ?, ?, ?)`,
    id,
    userId,
    csrf,
    new Date(now).toISOString(),
    new Date(now + THIRTY_DAYS * 1000).toISOString(),
    (c.req.header("user-agent") ?? "").slice(0, 220),
  );
  setCookie(c, cookieName(c.req.url), token, {
    httpOnly: true,
    secure: secure(c.req.url),
    sameSite: "Lax",
    path: "/",
    maxAge: THIRTY_DAYS,
  });
  return csrf;
}

export async function destroySession(c: Context<App>): Promise<void> {
  const url = c.req.url;
  const token = getCookie(c, cookieName(url)) ?? getCookie(c, "dmn_sid");
  if (token) await run(c.env.DB, "DELETE FROM sessions WHERE id = ?", await sessionId(token));
  // The __Host- prefix requires Secure even when clearing the cookie.
  deleteCookie(c, cookieName(url), { path: "/", secure: secure(url), sameSite: "Lax" });
  deleteCookie(c, "dmn_sid", { path: "/", secure: secure(url), sameSite: "Lax" });
}

export function assertCsrf(c: Context<App>, csrf: string): void {
  const given = c.req.header("x-csrf") ?? "";
  if (!safeEqualHex(given, csrf)) throw new HTTPException(403, { message: "csrf_failed" });
  const origin = c.req.header("origin");
  if (origin) {
    const url = new URL(c.req.url);
    if (url.protocol === "https:" && !allowedOrigins(c).has(origin)) {
      throw new HTTPException(403, { message: "origin_failed" });
    }
  }
}

/** The Worker origin plus any explicitly allow-listed public origins (reverse proxy). */
function allowedOrigins(c: Context<App>): Set<string> {
  const allowed = new Set<string>([new URL(c.req.url).origin]);
  for (const raw of (c.env.PUBLIC_ORIGINS ?? "").split(",")) {
    const value = raw.trim().replace(/\/+$/, "");
    if (value) allowed.add(value);
  }
  return allowed;
}

/**
 * Client IP for rate limiting. Cloudflare sets `cf-connecting-ip` to the
 * immediate peer, which is our cPanel proxy, so a trusted proxy may pass the
 * real address separately. Untrusted requests cannot spoof it.
 */
export function clientIp(c: Context<App>): string {
  const given = c.req.header("x-dmn-proxy-key") ?? "";
  const secret = c.env.TRUSTED_PROXY_KEY ?? "";
  if (secret && given && safeEqualHex(given, secret)) {
    const real = (c.req.header("x-dmn-client-ip") ?? "").trim();
    if (/^[0-9a-fA-F:.]{3,45}$/.test(real)) return real;
  }
  return c.req.header("cf-connecting-ip") ?? "local";
}

/** Fixed-window limiter backed by D1. Returns remaining tries. */
export async function rateLimit(db: D1Database, key: string, limit: number, windowSec: number): Promise<number> {
  const bucket = Math.floor(Date.now() / (windowSec * 1000));
  const k = `${key}:${bucket}`;
  await db
    .batch([
      db.prepare("INSERT OR IGNORE INTO rate_limits (key, count, window_start) VALUES (?, 0, ?)").bind(k, new Date().toISOString()),
      db.prepare("UPDATE rate_limits SET count = count + 1 WHERE key = ?").bind(k),
      db.prepare("DELETE FROM rate_limits WHERE window_start < ?").bind(new Date(Date.now() - 3600_000).toISOString()),
    ])
    .catch(() => undefined);
  const row = await one<{ count: number }>(db, "SELECT count FROM rate_limits WHERE key = ?", k);
  return Math.max(0, limit - (row?.count ?? 1) + 1);
}
