import { one } from "./db.js";

export async function configNumber(db: D1Database, key: string, fallback: number): Promise<number> {
  const row = await one<{ value_json: string }>(db, "SELECT value_json FROM config WHERE key = ?", key);
  const n = Number(row?.value_json);
  return Number.isFinite(n) ? n : fallback;
}

export async function configBool(db: D1Database, key: string, fallback = false): Promise<boolean> {
  const row = await one<{ value_json: string }>(db, "SELECT value_json FROM config WHERE key = ?", key);
  if (!row) return fallback;
  return row.value_json === "true";
}
