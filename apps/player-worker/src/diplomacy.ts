import { HTTPException } from "hono/http-exception";
import { iso, one, run, all, type CountryRow } from "./db.js";
import { importPremium } from "@dominion/core";
import { activeTreaty, endWar } from "./war.js";
import { notifyCountry } from "./notify.js";

const TYPES = new Set(["nap", "ceasefire", "peace"]);

export const OFFER_FA: Record<string, string> = {
  nap: "پیمان عدم تعرض",
  ceasefire: "آتش‌بس",
  peace: "پیمان صلح",
};

export async function createOffer(
  db: D1Database,
  from: CountryRow,
  to: CountryRow,
  type: string,
  terms: Record<string, unknown>,
  idem: string,
): Promise<number> {
  if (!TYPES.has(type)) throw new HTTPException(400, { message: "invalid_offer_type" });
  if (from.id === to.id) throw new HTTPException(400, { message: "self_offer" });
  if (type === "nap" && (await activeTreaty(db, from.id, to.id, "nap"))) throw new HTTPException(409, { message: "already_active" });
  if (type === "ceasefire" && (await activeTreaty(db, from.id, to.id, "ceasefire"))) throw new HTTPException(409, { message: "already_active" });
  const pending = await one<{ id: number }>(
    db,
    `SELECT id FROM diplomatic_offers WHERE status = 'pending' AND from_country_id = ? AND to_country_id = ? AND type = ?`,
    from.id,
    to.id,
    type,
  );
  if (pending) throw new HTTPException(409, { message: "offer_pending" });
  const now = iso(Date.now());
  const offer = await one<{ id: number }>(
    db,
    `INSERT INTO diplomatic_offers (public_id, from_country_id, to_country_id, type, terms_json, status, created_at, expires_at, idempotency_key)
     VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?) RETURNING id`,
    crypto.randomUUID().slice(0, 8),
    from.id,
    to.id,
    type,
    JSON.stringify(terms),
    now,
    iso(Date.now() + 48 * 3600_000),
    idem,
  );
  await notifyCountry(db, to.id, "diplomacy", 2, "پیشنهاد دیپلماتیک", `${from.name_fa} پیشنهاد «${OFFER_FA[type]}» فرستاد.`, "diplomacy");
  return offer!.id;
}

export async function respondOffer(db: D1Database, countryId: number, offerId: number, accept: boolean): Promise<{ type: string }> {
  const offer = await one<{
    id: number;
    from_country_id: number;
    to_country_id: number;
    type: string;
    terms_json: string;
    status: string;
    expires_at: string;
  }>(db, "SELECT * FROM diplomatic_offers WHERE id = ?", offerId);
  if (!offer) throw new HTTPException(404, { message: "offer_not_found" });
  if (offer.to_country_id !== countryId) throw new HTTPException(403, { message: "not_recipient" });
  if (offer.status !== "pending") throw new HTTPException(409, { message: "offer_not_pending" });
  if (new Date(offer.expires_at).getTime() < Date.now()) {
    await run(db, "UPDATE diplomatic_offers SET status = 'expired' WHERE id = ?", offerId);
    throw new HTTPException(410, { message: "offer_expired" });
  }

  const now = iso(Date.now());
  if (!accept) {
    await run(db, "UPDATE diplomatic_offers SET status = 'rejected', responded_at = ? WHERE id = ? AND status = 'pending'", now, offerId);
    await notifyCountry(db, offer.from_country_id, "diplomacy", 1, "پیشنهاد رد شد", `پیشنهاد «${OFFER_FA[offer.type]}» پذیرفته نشد.`, "diplomacy");
    return { type: offer.type };
  }

  const updated = await run(
    db,
    "UPDATE diplomatic_offers SET status = 'accepted', responded_at = ? WHERE id = ? AND status = 'pending'",
    now,
    offerId,
  );
  if (!updated.meta.changes) throw new HTTPException(409, { message: "offer_not_pending" });

  const a = offer.from_country_id;
  const b = offer.to_country_id;

  if (offer.type === "nap") {
    await run(
      db,
      `INSERT INTO treaties (type, a_country_id, b_country_id, status, terms_json, starts_at, expires_at, created_at)
       VALUES ('nap', ?, ?, 'active', '{}', ?, ?, ?)`,
      a,
      b,
      now,
      iso(Date.now() + 48 * 3600_000),
      now,
    );
  } else if (offer.type === "ceasefire") {
    await db.batch([
      db.prepare(
        `INSERT INTO treaties (type, a_country_id, b_country_id, status, terms_json, starts_at, expires_at, created_at)
         VALUES ('ceasefire', ?, ?, 'active', '{}', ?, ?, ?)`,
      ).bind(a, b, now, iso(Date.now() + 24 * 3600_000), now),
      db.prepare(
        "UPDATE operations SET status = 'ceasefire', ended_at = ? WHERE status = 'active' AND ((attacker_country_id = ? AND defender_country_id = ?) OR (attacker_country_id = ? AND defender_country_id = ?))",
      ).bind(now, a, b, b, a),
    ]);
  } else if (offer.type === "peace") {
    await db.batch([
      db.prepare(
        `INSERT INTO treaties (type, a_country_id, b_country_id, status, terms_json, starts_at, expires_at, created_at)
         VALUES ('peace', ?, ?, 'active', '{"status_quo":true}', ?, NULL, ?)`,
      ).bind(a, b, now, now),
      db.prepare(
        "UPDATE operations SET status = 'peace', ended_at = ? WHERE status IN ('active','ceasefire') AND ((attacker_country_id = ? AND defender_country_id = ?) OR (attacker_country_id = ? AND defender_country_id = ?))",
      ).bind(now, a, b, b, a),
      db.prepare(
        "UPDATE country_regions SET occupier_country_id = NULL, control_bp = 10000 WHERE (country_id = ? AND occupier_country_id = ?) OR (country_id = ? AND occupier_country_id = ?)",
      ).bind(a, b, b, a),
    ]);
    await endWar(db, a, b);
  }

  await notifyCountry(db, a, "diplomacy", 2, "پیشنهاد پذیرفته شد", `طرف مقابل «${OFFER_FA[offer.type]}» را پذیرفت.`, "diplomacy");
  await run(
    db,
    `INSERT INTO game_events (category, severity, actor_country_id, target_country_id, template_key, payload_json, visibility, created_at)
     VALUES ('diplomacy', 2, ?, ?, 'treaty.signed', ?, 'public', ?)`,
    a,
    b,
    JSON.stringify({ type: offer.type }),
    now,
  );
  return { type: offer.type };
}

export async function listDiplomacy(db: D1Database, countryId: number) {
  const offers = await all<{ id: number; from_country_id: number; from_name: string; type: string; created_at: string; expires_at: string; direction: string }>(
    db,
    `SELECT o.id, o.from_country_id, c.name_fa AS from_name, o.type, o.created_at, o.expires_at, 'in' AS direction
       FROM diplomatic_offers o JOIN countries c ON c.id = o.from_country_id
      WHERE o.to_country_id = ? AND o.status = 'pending'
     UNION ALL
     SELECT o.id, o.to_country_id, c.name_fa, o.type, o.created_at, o.expires_at, 'out'
       FROM diplomatic_offers o JOIN countries c ON c.id = o.to_country_id
      WHERE o.from_country_id = ? AND o.status = 'pending'
      ORDER BY created_at DESC LIMIT 30`,
    countryId,
    countryId,
  );
  const treaties = await all<{ id: number; type: string; a_country_id: number; b_country_id: number; a_name: string; b_name: string; expires_at: string | null; starts_at: string }>(
    db,
    `SELECT t.id, t.type, t.a_country_id, t.b_country_id, a.name_fa AS a_name, b.name_fa AS b_name, t.expires_at, t.starts_at
       FROM treaties t JOIN countries a ON a.id = t.a_country_id JOIN countries b ON b.id = t.b_country_id
      WHERE t.status = 'active' AND (t.a_country_id = ? OR t.b_country_id = ?) AND (t.expires_at IS NULL OR t.expires_at > ?)
      ORDER BY t.id DESC LIMIT 30`,
    countryId,
    countryId,
    iso(Date.now()),
  );
  const wars = await all<{ id: number; a_name: string; b_name: string; attacker_country_id: number; defender_country_id: number }>(
    db,
    `SELECT w.id, a.name_fa AS a_name, b.name_fa AS b_name, w.attacker_country_id, w.defender_country_id
       FROM wars w JOIN countries a ON a.id = w.attacker_country_id JOIN countries b ON b.id = w.defender_country_id
      WHERE w.status = 'active' AND (w.attacker_country_id = ? OR w.defender_country_id = ?)`,
    countryId,
    countryId,
  );
  const alliance = await one<{ id: number; name: string; tag: string; role: string }>(
    db,
    `SELECT al.id, al.name, al.tag, m.role FROM alliance_members m JOIN alliances al ON al.id = m.alliance_id WHERE m.country_id = ?`,
    countryId,
  );
  return { offers, treaties, wars, alliance };
}

export async function listAlliances(db: D1Database, countryId: number) {
  const rows = await all<{ id: number; name: string; tag: string; leader_name: string; members: number }>(
    db,
    `SELECT al.id, al.name, al.tag, c.name_fa AS leader_name, COUNT(m.country_id) AS members
       FROM alliances al JOIN countries c ON c.id = al.leader_country_id
       LEFT JOIN alliance_members m ON m.alliance_id = al.id
      GROUP BY al.id ORDER BY members DESC LIMIT 30`,
  );
  const mine = await one<{ alliance_id: number; role: string }>(db, "SELECT alliance_id, role FROM alliance_members WHERE country_id = ?", countryId);
  const members = mine
    ? await all<{ name_fa: string; iso2: string; role: string }>(
        db,
        `SELECT c.name_fa, c.iso2, m.role FROM alliance_members m JOIN countries c ON c.id = m.country_id WHERE m.alliance_id = ? ORDER BY m.role, c.name_fa`,
        mine.alliance_id,
      )
    : [];
  return { alliances: rows, mine, members };
}

export async function createAlliance(db: D1Database, country: CountryRow, name: string, tag: string): Promise<number> {
  const cleanName = name.trim().slice(0, 40);
  const cleanTag = tag.trim().toUpperCase().slice(0, 6);
  if (cleanName.length < 3 || !/^[A-Z0-9]{2,6}$/.test(cleanTag)) throw new HTTPException(400, { message: "invalid_alliance" });
  const exists = await one<{ id: number }>(db, "SELECT id FROM alliance_members WHERE country_id = ?", country.id);
  if (exists) throw new HTTPException(409, { message: "already_in_alliance" });
  const tagTaken = await one<{ id: number }>(db, "SELECT id FROM alliances WHERE tag = ?", cleanTag);
  if (tagTaken) throw new HTTPException(409, { message: "tag_taken" });
  const fx = (await one<{ fx_bp: number }>(db, "SELECT fx_bp FROM country_state WHERE country_id = ?", country.id))?.fx_bp ?? 10000;
  const cost = Math.round(country.gdp * 0.001 * importPremium(fx));
  const paid = await run(db, "UPDATE country_state SET treasury = treasury - ? WHERE country_id = ? AND treasury >= ?", cost, country.id, cost);
  if (!paid.meta.changes) throw new HTTPException(400, { message: "insufficient_funds" });
  const now = iso(Date.now());
  await run(db,
    "INSERT INTO financial_ledger (country_id, account, direction, amount, reason, created_at) VALUES (?, 'diplomacy', 'debit', ?, 'diplomacy.alliance', ?)",
    country.id, cost, now);
  const al = await one<{ id: number }>(
    db,
    "INSERT INTO alliances (public_id, name, tag, leader_country_id, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id",
    crypto.randomUUID().slice(0, 8),
    cleanName,
    cleanTag,
    country.id,
    now,
  );
  await run(db, "INSERT INTO alliance_members (alliance_id, country_id, role, joined_at) VALUES (?, ?, 'leader', ?)", al!.id, country.id, now);
  return al!.id;
}

export async function joinAlliance(db: D1Database, country: CountryRow, allianceId: number): Promise<void> {
  const exists = await one<{ id: number }>(db, "SELECT id FROM alliance_members WHERE country_id = ?", country.id);
  if (exists) throw new HTTPException(409, { message: "already_in_alliance" });
  const al = await one<{ id: number }>(db, "SELECT id FROM alliances WHERE id = ?", allianceId);
  if (!al) throw new HTTPException(404, { message: "alliance_not_found" });
  const count = await one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM alliance_members WHERE alliance_id = ?", allianceId);
  if ((count?.n ?? 0) >= 20) throw new HTTPException(409, { message: "alliance_full" });
  await run(db, "INSERT INTO alliance_members (alliance_id, country_id, role, joined_at) VALUES (?, ?, 'member', ?)", allianceId, country.id, iso(Date.now()));
}

export async function leaveAlliance(db: D1Database, country: CountryRow): Promise<void> {
  const mine = await one<{ alliance_id: number; role: string }>(db, "SELECT alliance_id, role FROM alliance_members WHERE country_id = ?", country.id);
  if (!mine) throw new HTTPException(404, { message: "not_in_alliance" });
  await run(db, "DELETE FROM alliance_members WHERE country_id = ?", country.id);
  if (mine.role === "leader") {
    const next = await one<{ country_id: number }>(db, "SELECT country_id FROM alliance_members WHERE alliance_id = ? ORDER BY joined_at LIMIT 1", mine.alliance_id);
    if (next) {
      await run(db, "UPDATE alliance_members SET role = 'leader' WHERE alliance_id = ? AND country_id = ?", mine.alliance_id, next.country_id);
    } else {
      await run(db, "DELETE FROM alliances WHERE id = ?", mine.alliance_id);
    }
  }
}
