export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  AUTH_PEPPER: string;
  SESSION_PEPPER: string;
  ENVIRONMENT: string;
  SCHEDULER_SECRET?: string;
  /** Extra browser origins allowed to call mutating endpoints (e.g. a cPanel reverse proxy). */
  PUBLIC_ORIGINS?: string;
  /** Shared secret that lets a trusted reverse proxy supply the real client IP. */
  TRUSTED_PROXY_KEY?: string;
}

export const nowIso = () => new Date().toISOString();
export const iso = (ms: number) => new Date(ms).toISOString();

export async function one<T>(db: D1Database, sql: string, ...args: unknown[]): Promise<T | null> {
  return (await db.prepare(sql).bind(...args).first<T>()) ?? null;
}

export async function all<T>(db: D1Database, sql: string, ...args: unknown[]): Promise<T[]> {
  const r = await db.prepare(sql).bind(...args).all<T>();
  return r.results ?? [];
}

export async function run(db: D1Database, sql: string, ...args: unknown[]) {
  return db.prepare(sql).bind(...args).run();
}

export interface UserRow {
  id: number;
  public_id: string;
  handle: string;
  display_name: string;
  auth_hash: string;
  salt: string;
  kdf_iterations: number;
  status: string;
  reputation: number;
  created_at: string;
  last_seen_at: string | null;
  tutorial_done?: number;
}

export interface CountryRow {
  id: number;
  code: string;
  iso2: string;
  name_fa: string;
  name_en: string;
  continent: string;
  population: number;
  gdp: number;
  profile_json: string;
  owner_id: number | null;
  status: string;
  claimed_at: string | null;
  version: number;
}

export interface StateRow {
  country_id: number;
  treasury: number;
  debt: number;
  stability_bp: number;
  satisfaction_bp: number;
  tax_bp: number;
  inflation_bp?: number;
  fx_bp?: number;
  economic_output: number;
  deficit_days: number;
  last_settled_at: string;
  updated_at: string;
  war_exhaustion_bp?: number;
}

export interface SessionRow {
  id: string;
  user_id: number;
  csrf: string;
  created_at: string;
  expires_at: string;
}
