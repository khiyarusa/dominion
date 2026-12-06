import { one, run } from "./db.js";

export async function notifyUser(
  db: D1Database,
  userId: number | null,
  kind: string,
  severity: number,
  titleFa: string,
  bodyFa: string,
  link: string | null = null,
): Promise<void> {
  if (!userId) return;
  await run(
    db,
    `INSERT INTO notifications (user_id, kind, severity, title_fa, body_fa, link, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    userId,
    kind,
    severity,
    titleFa,
    bodyFa,
    link,
    new Date().toISOString(),
  ).catch(() => undefined);
}

export async function notifyCountry(
  db: D1Database,
  countryId: number,
  kind: string,
  severity: number,
  titleFa: string,
  bodyFa: string,
  link: string | null = null,
): Promise<void> {
  const row = await one<{ owner_id: number | null }>(db, "SELECT owner_id FROM countries WHERE id = ?", countryId);
  await notifyUser(db, row?.owner_id ?? null, kind, severity, titleFa, bodyFa, link);
}

export async function unreadCount(db: D1Database, userId: number): Promise<number> {
  const row = await one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL", userId);
  return row?.n ?? 0;
}
