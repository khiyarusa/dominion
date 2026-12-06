import { HTTPException } from "hono/http-exception";
import {
  UNIT_BATCH,
  UNITS,
  unitCost,
  unitUpkeep,
  type CountryProfile,
  type UnitDef,
  type UnitKey,
} from "@dominion/core";
import { all, iso, one, run, type CountryRow } from "./db.js";

export interface UnitRow {
  id: number;
  country_id: number;
  type: string;
  quantity: number;
  readiness_bp: number;
  experience_bp: number;
}

export function unitDef(type: string): UnitDef {
  const def = UNITS.find((u) => u.key === type);
  if (!def) throw new HTTPException(400, { message: "unknown_unit" });
  return def;
}

export async function loadUnits(db: D1Database, countryId: number): Promise<UnitRow[]> {
  const rows = await all<UnitRow>(db, "SELECT * FROM military_units WHERE country_id = ?", countryId);
  const byType = new Map(rows.map((r) => [r.type, r]));
  return UNITS.map((u) => {
    const r = byType.get(u.key);
    return (
      r ?? {
        id: 0,
        country_id: countryId,
        type: u.key,
        quantity: 0,
        readiness_bp: 7000,
        experience_bp: 0,
      }
    );
  });
}

export interface MilitarySummary {
  units: (UnitDef & { quantity: number; readinessBp: number; upkeep: number; attackPower: number; defensePower: number })[];
  totalUnits: number;
  personnel: number;
  upkeep: number;
  readinessBp: number;
  attackPower: number;
  defensePower: number;
}

export function summarize(units: UnitRow[], gdp: number): MilitarySummary {
  let totalUnits = 0;
  let weightedReadiness = 0;
  let attackPower = 0;
  let defensePower = 0;
  let upkeep = 0;
  const out = UNITS.map((def) => {
    const row = units.find((u) => u.type === def.key);
    const qty = row?.quantity ?? 0;
    const readiness = row?.readiness_bp ?? 7000;
    totalUnits += qty;
    weightedReadiness += readiness * qty;
    attackPower += qty * def.attack * (readiness / 10000) ** 1.5;
    defensePower += qty * def.defense * (readiness / 10000) ** 1.5;
    upkeep += unitUpkeep(def, gdp, qty);
    return {
      ...def,
      quantity: qty,
      readinessBp: readiness,
      upkeep: unitUpkeep(def, gdp, qty),
      attackPower: Math.round(qty * def.attack * (readiness / 10000) ** 1.5),
      defensePower: Math.round(qty * def.defense * (readiness / 10000) ** 1.5),
    };
  });
  return {
    units: out,
    totalUnits,
    personnel: totalUnits * 1000,
    upkeep,
    readinessBp: totalUnits > 0 ? Math.round(weightedReadiness / totalUnits) : 7000,
    attackPower: Math.round(attackPower),
    defensePower: Math.round(defensePower),
  };
}

export async function militaryUpkeep(db: D1Database, countryId: number, gdp: number): Promise<number> {
  const units = await loadUnits(db, countryId);
  return units.reduce((sum, row) => sum + unitUpkeep(unitDef(row.type), gdp, row.quantity), 0);
}

export async function recruit(
  db: D1Database,
  country: CountryRow,
  profile: CountryProfile,
  type: UnitKey,
  batches: number,
  fxBp = 10000,
): Promise<{ type: string; troops: number; readinessBp: number }> {
  if (!Number.isInteger(batches) || batches < 1 || batches > 20) throw new HTTPException(400, { message: "invalid_batches" });
  const def = unitDef(type);
  const cost = unitCost(def, profile, country.gdp, batches, fxBp);
  const state = await one<{ treasury: number }>(db, "SELECT treasury FROM country_state WHERE country_id = ?", country.id);
  if (!state) throw new HTTPException(500, { message: "state_missing" });
  if (state.treasury < cost.money) throw new HTTPException(400, { message: "insufficient_funds" });
  const steel = await one<{ amount: number }>(db, "SELECT amount FROM country_resources WHERE country_id = ? AND resource = 'steel'", country.id);
  const alu = await one<{ amount: number }>(db, "SELECT amount FROM country_resources WHERE country_id = ? AND resource = 'aluminium'", country.id);
  const rare = await one<{ amount: number }>(db, "SELECT amount FROM country_resources WHERE country_id = ? AND resource = 'rare_minerals'", country.id);
  if ((steel?.amount ?? 0) < cost.steel) throw new HTTPException(400, { message: "insufficient_steel" });
  if ((alu?.amount ?? 0) < cost.alu) throw new HTTPException(400, { message: "insufficient_aluminium" });
  if ((rare?.amount ?? 0) < cost.rare) throw new HTTPException(400, { message: "insufficient_rare" });

  const now = iso(Date.now());
  const results = await db.batch([
    db.prepare("UPDATE country_state SET treasury = treasury - ?, updated_at = ? WHERE country_id = ? AND treasury >= ?").bind(cost.money, now, country.id, cost.money),
    db.prepare("UPDATE country_resources SET amount = amount - ? WHERE country_id = ? AND resource = 'steel' AND amount >= ?").bind(cost.steel, country.id, cost.steel),
    db.prepare("UPDATE country_resources SET amount = amount - ? WHERE country_id = ? AND resource = 'aluminium' AND amount >= ?").bind(cost.alu, country.id, cost.alu),
    db.prepare("UPDATE country_resources SET amount = amount - ? WHERE country_id = ? AND resource = 'rare_minerals' AND amount >= ?").bind(cost.rare, country.id, cost.rare),
    db.prepare(
      `INSERT INTO military_units (country_id, type, quantity, readiness_bp, experience_bp)
       VALUES (?, ?, ?, 7000, 0)
       ON CONFLICT(country_id, type) DO UPDATE SET
         readiness_bp = CAST((military_units.readiness_bp * military_units.quantity + 7000 * excluded.quantity) AS INTEGER)
                        / MAX(1, military_units.quantity + excluded.quantity),
         quantity = military_units.quantity + excluded.quantity`,
    ).bind(country.id, type, cost.troops),
  ]);

  const moneyOk = Boolean(results[0]?.meta?.changes);
  const steelOk = cost.steel === 0 || Boolean(results[1]?.meta?.changes);
  const aluOk = cost.alu === 0 || Boolean(results[2]?.meta?.changes);
  const rareOk = cost.rare === 0 || Boolean(results[3]?.meta?.changes);
  if (!moneyOk || !steelOk || !aluOk || !rareOk) {
    const refunds: D1PreparedStatement[] = [
      db.prepare("UPDATE military_units SET quantity = MAX(0, quantity - ?) WHERE country_id = ? AND type = ?").bind(cost.troops, country.id, type),
    ];
    if (moneyOk) refunds.push(db.prepare("UPDATE country_state SET treasury = treasury + ? WHERE country_id = ?").bind(cost.money, country.id));
    if (steelOk) refunds.push(db.prepare("UPDATE country_resources SET amount = amount + ? WHERE country_id = ? AND resource = 'steel'").bind(cost.steel, country.id));
    if (aluOk) refunds.push(db.prepare("UPDATE country_resources SET amount = amount + ? WHERE country_id = ? AND resource = 'aluminium'").bind(cost.alu, country.id));
    if (rareOk) refunds.push(db.prepare("UPDATE country_resources SET amount = amount + ? WHERE country_id = ? AND resource = 'rare_minerals'").bind(cost.rare, country.id));
    await db.batch(refunds);
    throw new HTTPException(400, { message: "insufficient_resources" });
  }
  await run(db,
    "INSERT INTO financial_ledger (country_id, account, direction, amount, reason, created_at) VALUES (?, 'military', 'debit', ?, 'military.recruit', ?)",
    country.id, cost.money, now);

  const row = await one<UnitRow>(db, "SELECT * FROM military_units WHERE country_id = ? AND type = ?", country.id, type);
  return { type, troops: cost.troops, readinessBp: row?.readiness_bp ?? 7000 };
}

export async function adjustReadiness(db: D1Database, countryId: number, delta: number): Promise<void> {
  await run(
    db,
    "UPDATE military_units SET readiness_bp = MAX(1500, MIN(9500, readiness_bp + ?)) WHERE country_id = ?",
    delta,
    countryId,
  );
}

export async function applyLosses(db: D1Database, countryId: number, type: string, ratio: number): Promise<number> {
  const row = await one<UnitRow>(db, "SELECT * FROM military_units WHERE country_id = ? AND type = ?", countryId, type);
  if (!row || row.quantity <= 0) return 0;
  const lost = Math.max(1, Math.round(row.quantity * ratio));
  await run(
    db,
    "UPDATE military_units SET quantity = MAX(0, quantity - ?), experience_bp = MIN(10000, experience_bp + 40) WHERE country_id = ? AND type = ?",
    lost,
    countryId,
    type,
  );
  return lost;
}

export { UNIT_BATCH };
