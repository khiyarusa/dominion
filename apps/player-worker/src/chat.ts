import { HTTPException } from "hono/http-exception";
import { all, iso, one, run } from "./db.js";

export interface ChatUser {
  id: number;
  handle: string;
  display_name: string;
}
export interface ChatCountry {
  id: number;
  name_fa: string;
  iso2: string;
}

export interface Channel {
  conversationId: number;
  kind: "global" | "alliance" | "dm";
  title: string;
}

export async function resolveChannel(
  db: D1Database,
  user: ChatUser,
  country: ChatCountry | null,
  raw: string,
): Promise<Channel> {
  if (raw === "global") {
    const row = await ensureConversation(db, "global", "global", null, null, null);
    return { conversationId: row, kind: "global", title: "گفتگوی جهانی" };
  }
  if (raw === "alliance") {
    if (!country) throw new HTTPException(409, { message: "no_country" });
    const m = await one<{ alliance_id: number; name: string }>(
      db,
      "SELECT m.alliance_id, a.name FROM alliance_members m JOIN alliances a ON a.id = m.alliance_id WHERE m.country_id = ?",
      country.id,
    );
    if (!m) throw new HTTPException(403, { message: "not_in_alliance" });
    const conv = await ensureConversation(db, `alliance:${m.alliance_id}`, "alliance", m.alliance_id, null, null);
    return { conversationId: conv, kind: "alliance", title: `گفتگوی ${m.name}` };
  }
  if (raw.startsWith("dm:")) {
    const targetCountryId = Number(raw.slice(3));
    const target = await one<{ owner_id: number | null; name_fa: string }>(
      db,
      "SELECT owner_id, name_fa FROM countries WHERE id = ? AND status = 'owned'",
      targetCountryId,
    );
    if (!target?.owner_id) throw new HTTPException(404, { message: "target_not_owned" });
    if (target.owner_id === user.id) throw new HTTPException(400, { message: "self_dm" });
    const lo = Math.min(user.id, target.owner_id);
    const hi = Math.max(user.id, target.owner_id);
    const conv = await ensureConversation(db, `dm:${lo}:${hi}`, "dm", null, lo, hi);
    return { conversationId: conv, kind: "dm", title: target.name_fa };
  }
  throw new HTTPException(400, { message: "unknown_channel" });
}

async function ensureConversation(
  db: D1Database,
  key: string,
  kind: string,
  allianceId: number | null,
  a: number | null,
  b: number | null,
): Promise<number> {
  const existing = await one<{ id: number }>(db, "SELECT id FROM conversations WHERE key = ?", key);
  if (existing) return existing.id;
  const row = await one<{ id: number }>(
    db,
    "INSERT INTO conversations (key, kind, alliance_id, user_a, user_b, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
    key,
    kind,
    allianceId,
    a,
    b,
    iso(Date.now()),
  );
  return row!.id;
}

export async function listMessages(db: D1Database, conversationId: number, limit = 50) {
  const rows = await all<{
    id: number;
    body: string;
    created_at: string;
    user_id: number;
    handle: string;
    display_name: string;
    country_name: string | null;
    iso2: string | null;
  }>(
    db,
    `SELECT m.id, m.body, m.created_at, m.user_id, u.handle, u.display_name,
            c.name_fa AS country_name, c.iso2
       FROM messages m JOIN users u ON u.id = m.user_id
       LEFT JOIN countries c ON c.owner_id = u.id
      WHERE m.conversation_id = ? AND m.deleted_at IS NULL
      ORDER BY m.id DESC LIMIT ?`,
    conversationId,
    limit,
  );
  return rows.reverse();
}

export async function postMessage(db: D1Database, conversationId: number, userId: number, raw: string): Promise<number> {
  const body = raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/\n{3,}/g, "\n\n").trim();
  if (body.length < 1) throw new HTTPException(400, { message: "empty_message" });
  if (body.length > 280) throw new HTTPException(400, { message: "message_too_long" });
  const recent = await one<{ body: string }>(
    db,
    "SELECT body FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1",
    conversationId,
    userId,
  );
  if (recent?.body === body) throw new HTTPException(409, { message: "duplicate_message" });
  const row = await one<{ id: number }>(
    db,
    "INSERT INTO messages (conversation_id, user_id, body, created_at) VALUES (?, ?, ?, ?) RETURNING id",
    conversationId,
    userId,
    body,
    iso(Date.now()),
  );
  return row!.id;
}

export async function deleteMessage(db: D1Database, messageId: number, userId: number, admin: boolean): Promise<void> {
  const msg = await one<{ id: number; user_id: number; created_at: string }>(db, "SELECT id, user_id, created_at FROM messages WHERE id = ?", messageId);
  if (!msg) throw new HTTPException(404, { message: "message_not_found" });
  if (!admin) {
    if (msg.user_id !== userId) throw new HTTPException(403, { message: "not_owner" });
    if (Date.now() - new Date(msg.created_at).getTime() > 5 * 60_000) throw new HTTPException(403, { message: "too_late" });
  }
  await run(db, "UPDATE messages SET deleted_at = ?, deleted_by = ? WHERE id = ?", iso(Date.now()), userId, messageId);
}

export async function reportMessage(db: D1Database, reporterId: number, messageId: number, reason: string): Promise<void> {
  const msg = await one<{ user_id: number }>(db, "SELECT user_id FROM messages WHERE id = ? AND deleted_at IS NULL", messageId);
  if (!msg) throw new HTTPException(404, { message: "message_not_found" });
  if (msg.user_id === reporterId) throw new HTTPException(400, { message: "self_report" });
  await run(
    db,
    `INSERT INTO player_reports (reporter_user_id, target_user_id, message_id, reason, status, created_at)
     VALUES (?, ?, ?, ?, 'open', ?)`,
    reporterId,
    msg.user_id,
    messageId,
    reason.slice(0, 300),
    iso(Date.now()),
  );
}
