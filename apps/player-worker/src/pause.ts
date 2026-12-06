import { one } from "./db.js";

export type PauseScope = "military" | "market" | "diplomacy" | null;

export async function isPaused(db: D1Database, scope: PauseScope = null): Promise<boolean> {
  const keys = ["world.paused"];
  if (scope) keys.push(`world.pause.${scope}`);
  const rows = await one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM config WHERE key IN (${keys.map(() => "?").join(",")}) AND value_json = 'true'`,
    ...keys,
  );
  return (rows?.n ?? 0) > 0;
}
