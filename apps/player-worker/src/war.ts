import { HTTPException } from "hono/http-exception";
import { REGION_KINDS, STANCES, battlePower, importPremium, seededRandom } from "@dominion/core";
import { all, iso, one, run, type CountryRow } from "./db.js";
import { adjustReadiness, applyLosses, loadUnits, unitDef } from "./military.js";
import { notifyCountry, notifyUser } from "./notify.js";

export interface RegionRow {
  id: number;
  country_id: number;
  key: string;
  name_fa: string;
  kind: string;
  control_country_id: number | null;
  occupier_country_id: number | null;
  control_bp: number;
  fortification: number;
}

export interface OperationRow {
  id: number;
  public_id: string;
  attacker_country_id: number;
  defender_country_id: number;
  region_id: number;
  stance: string;
  status: string;
  control_start_bp: number;
  control_bp: number;
  ticks: number;
  next_tick_at: string;
  seed: string;
  attacker_power: number;
  defender_power: number;
  attacker_losses: number;
  defender_losses: number;
  started_at: string;
  ended_at: string | null;
  attacker_decision: string | null;
  defender_decision: string | null;
  decision_tick: number;
}

export async function getRegions(db: D1Database, countryId: number): Promise<RegionRow[]> {
  return all<RegionRow>(db, "SELECT * FROM country_regions WHERE country_id = ? ORDER BY id", countryId);
}

export async function activeTreaty(db: D1Database, a: number, b: number, type: string): Promise<boolean> {
  const row = await one<{ id: number }>(
    db,
    `SELECT id FROM treaties
      WHERE type = ? AND status = 'active'
        AND ((a_country_id = ? AND b_country_id = ?) OR (a_country_id = ? AND b_country_id = ?))
        AND (expires_at IS NULL OR expires_at > ?)
      LIMIT 1`,
    type,
    a,
    b,
    b,
    a,
    iso(Date.now()),
  );
  return Boolean(row);
}

export async function declareWar(db: D1Database, attacker: CountryRow, defender: CountryRow): Promise<number> {
  if (attacker.id === defender.id) throw new HTTPException(400, { message: "self_war" });
  if (await activeTreaty(db, attacker.id, defender.id, "nap")) throw new HTTPException(409, { message: "non_aggression_pact" });
  if (await activeTreaty(db, attacker.id, defender.id, "ceasefire")) throw new HTTPException(409, { message: "ceasefire_active" });
  const existing = await one<{ id: number }>(
    db,
    "SELECT id FROM wars WHERE status = 'active' AND attacker_country_id = ? AND defender_country_id = ?",
    attacker.id,
    defender.id,
  );
  if (existing) return existing.id;
  const now = iso(Date.now());
  const res = await one<{ id: number }>(
    db,
    "INSERT INTO wars (attacker_country_id, defender_country_id, status, started_at) VALUES (?, ?, 'active', ?) RETURNING id",
    attacker.id,
    defender.id,
    now,
  );
  await notifyCountry(db, defender.id, "war", 3, "اعلان جنگ", `${attacker.name_fa} به ${defender.name_fa} اعلان جنگ داد.`, "military");
  await run(
    db,
    `INSERT INTO game_events (category, severity, actor_country_id, target_country_id, template_key, payload_json, visibility, created_at)
     VALUES ('military', 3, ?, ?, 'war.declared', ?, 'public', ?)`,
    attacker.id,
    defender.id,
    JSON.stringify({ attacker: attacker.name_fa, defender: defender.name_fa }),
    now,
  );
  return res!.id;
}

export interface LaunchInput {
  regionId: number;
  stance: "blitz" | "attrition" | "siege";
  commitments: Record<string, number>;
}

export async function launchOperation(
  db: D1Database,
  attacker: CountryRow,
  defender: CountryRow,
  input: LaunchInput,
  idem: string,
): Promise<{ operationId: number; nextTickAt: string }> {
  const region = await one<RegionRow>(db, "SELECT * FROM country_regions WHERE id = ?", input.regionId);
  if (!region || region.country_id !== defender.id) throw new HTTPException(404, { message: "region_not_found" });
  if (region.occupier_country_id) throw new HTTPException(409, { message: "region_already_occupied" });
  if (!STANCES[input.stance]) throw new HTTPException(400, { message: "invalid_stance" });

  const units = await loadUnits(db, attacker.id);
  let totalCommitted = 0;
  const chosen: { row: (typeof units)[number]; qty: number }[] = [];
  for (const [type, qty] of Object.entries(input.commitments)) {
    if (!Number.isInteger(qty) || qty <= 0) continue;
    const row = units.find((u) => u.type === type);
    if (!row || row.id === 0) throw new HTTPException(400, { message: "unit_not_available" });
    if (qty > row.quantity) throw new HTTPException(400, { message: "insufficient_units" });
    unitDef(type);
    chosen.push({ row, qty });
    totalCommitted += qty;
  }
  if (totalCommitted <= 0) throw new HTTPException(400, { message: "no_units_committed" });

  const state = await one<{ treasury: number; fx_bp: number }>(db, "SELECT treasury, fx_bp FROM country_state WHERE country_id = ?", attacker.id);
  const profile = JSON.parse(attacker.profile_json) as { oilCap: number };
  const costMoney = Math.round(attacker.gdp * 0.002 * importPremium(state?.fx_bp ?? 10000));
  const costOil = Math.round(profile.oilCap * 0.5 * 1000);
  if (!state || state.treasury < costMoney) throw new HTTPException(400, { message: "insufficient_funds" });
  const oil = await one<{ amount: number }>(db, "SELECT amount FROM country_resources WHERE country_id = ? AND resource = 'oil'", attacker.id);
  if ((oil?.amount ?? 0) < costOil) throw new HTTPException(400, { message: "insufficient_oil" });

  await declareWar(db, attacker, defender);

  const now = iso(Date.now());
  const next = iso(Date.now() + 5 * 60_000);
  const seed = crypto.randomUUID();
  const moneyOk = await run(
    db,
    "UPDATE country_state SET treasury = treasury - ?, updated_at = ? WHERE country_id = ? AND treasury >= ?",
    costMoney,
    now,
    attacker.id,
    costMoney,
  );
  if (!moneyOk.meta.changes) throw new HTTPException(400, { message: "insufficient_funds" });
  await run(db,
    "INSERT INTO financial_ledger (country_id, account, direction, amount, reason, created_at) VALUES (?, 'military', 'debit', ?, 'military.operation', ?)",
    attacker.id, costMoney, now);
  if (costOil > 0) {
    await run(
      db,
      "UPDATE country_resources SET amount = amount - ? WHERE country_id = ? AND resource = 'oil' AND amount >= ?",
      costOil,
      attacker.id,
      costOil,
    );
  }

  const op = await one<{ id: number }>(
    db,
    `INSERT INTO operations
      (public_id, attacker_country_id, defender_country_id, region_id, stance, status, control_start_bp, control_bp,
       ticks, next_tick_at, seed, started_at, idempotency_key)
     VALUES (?, ?, ?, ?, ?, 'active', ?, ?, 0, ?, ?, ?, ?) RETURNING id`,
    crypto.randomUUID().slice(0, 8),
    attacker.id,
    defender.id,
    region.id,
    input.stance,
    region.control_bp,
    region.control_bp,
    next,
    seed,
    now,
    idem,
  );

  const stmts = chosen.map((c) =>
    db.prepare("INSERT INTO operation_units (operation_id, unit_id, committed) VALUES (?, ?, ?)").bind(op!.id, c.row.id, c.qty),
  );
  if (stmts.length) await db.batch(stmts);
  await adjustReadiness(db, attacker.id, -300);
  await notifyCountry(
    db,
    defender.id,
    "attack",
    3,
    "عملیات نظامی",
    `${attacker.name_fa} عملیاتی با راهبرد «${STANCES[input.stance]!.fa}» در منطقه ${region.name_fa} آغاز کرد.`,
    "military",
  );
  await run(
    db,
    `INSERT INTO game_events (category, severity, actor_country_id, target_country_id, template_key, payload_json, visibility, created_at)
     VALUES ('military', 2, ?, ?, 'operation.launched', ?, 'public', ?)`,
    attacker.id,
    defender.id,
    JSON.stringify({ attacker: attacker.name_fa, defender: defender.name_fa, region: region.name_fa }),
    now,
  );
  return { operationId: op!.id, nextTickAt: next };
}

async function finishOperation(db: D1Database, op: OperationRow, status: string, note: string): Promise<void> {
  await run(db, "UPDATE operations SET status = ?, ended_at = ?, attacker_decision = NULL, defender_decision = NULL WHERE id = ?", status, iso(Date.now()), op.id);
  const atk = await one<CountryRow>(db, "SELECT * FROM countries WHERE id = ?", op.attacker_country_id);
  const def = await one<CountryRow>(db, "SELECT * FROM countries WHERE id = ?", op.defender_country_id);
  await notifyCountry(db, op.attacker_country_id, "operation", 1, "پایان عملیات", note);
  await notifyCountry(db, op.defender_country_id, "operation", 2, "پایان عملیات", note);
  await run(
    db,
    `INSERT INTO game_events (category, severity, actor_country_id, target_country_id, template_key, payload_json, visibility, created_at)
     VALUES ('military', 1, ?, ?, 'operation.ended', ?, 'public', ?)`,
    op.attacker_country_id,
    op.defender_country_id,
    JSON.stringify({ attacker: atk?.name_fa, defender: def?.name_fa, status }),
    iso(Date.now()),
  );
}

async function checkCapitulation(db: D1Database, op: OperationRow): Promise<void> {
  const def = await one<CountryRow>(db, "SELECT * FROM countries WHERE id = ?", op.defender_country_id);
  if (!def || !def.owner_id) return;
  const regions = await getRegions(db, def.id);
  const occupied = regions.filter((r) => r.occupier_country_id === op.attacker_country_id);
  const capital = regions.find((r) => r.kind === "capital");
  const capitalFallen = capital?.occupier_country_id === op.attacker_country_id;
  const decisive = (capitalFallen && occupied.length >= 3) || occupied.length >= 4;
  if (!decisive) return;

  const ownerId = def.owner_id;
  const now = iso(Date.now());
  await db.batch([
    db.prepare("UPDATE countries SET owner_id = NULL, status = 'unowned', claimed_at = NULL, version = version + 1 WHERE id = ?").bind(def.id),
    db.prepare("UPDATE ownership_history SET ended_at = ?, end_reason = 'conquered' WHERE country_id = ? AND ended_at IS NULL").bind(now, def.id),
    db.prepare("DELETE FROM country_state WHERE country_id = ?").bind(def.id),
    db.prepare("DELETE FROM country_resources WHERE country_id = ?").bind(def.id),
    db.prepare("DELETE FROM military_units WHERE country_id = ?").bind(def.id),
    db.prepare("DELETE FROM construction_orders WHERE country_id = ?").bind(def.id),
    db.prepare("DELETE FROM research_projects WHERE country_id = ?").bind(def.id),
    db.prepare("DELETE FROM buildings WHERE country_id = ?").bind(def.id),
    db.prepare("DELETE FROM country_techs WHERE country_id = ?").bind(def.id),
    db.prepare("UPDATE country_regions SET occupier_country_id = NULL, control_bp = 10000, control_country_id = ? WHERE country_id = ?").bind(def.id, def.id),
    db.prepare("UPDATE wars SET status = 'ended', ended_at = ? WHERE status = 'active' AND (attacker_country_id = ? OR defender_country_id = ?)").bind(now, def.id, def.id),
    db.prepare("UPDATE operations SET status = 'ended', ended_at = ? WHERE status = 'active' AND (attacker_country_id = ? OR defender_country_id = ?)").bind(now, def.id, def.id),
    db.prepare(
      `INSERT INTO game_events (category, severity, actor_country_id, target_country_id, template_key, payload_json, visibility, created_at)
       VALUES ('military', 3, ?, ?, 'country.capitulated', ?, 'public', ?)`,
    ).bind(op.attacker_country_id, def.id, JSON.stringify({ country: def.name_fa, winner: op.attacker_country_id }), now),
  ]);
  await notifyUser(
    db,
    ownerId,
    "capitulation",
    3,
    "سقوط کشور",
    `کشور ${def.name_fa} سقوط کرد. می‌توانید کشور آزاد دیگری انتخاب کنید.`,
    "select",
  );
}

export async function tickOperation(db: D1Database, opId: number): Promise<void> {
  const op = await one<OperationRow>(db, "SELECT * FROM operations WHERE id = ?", opId);
  if (!op || op.status !== "active") return;
  const next = iso(Date.now() + 5 * 60_000);
  const claim = await run(
    db,
    "UPDATE operations SET next_tick_at = ? WHERE id = ? AND status = 'active' AND ticks = ?",
    next,
    op.id,
    op.ticks,
  );
  if (!claim.meta.changes) return;

  const region = await one<RegionRow>(db, "SELECT * FROM country_regions WHERE id = ?", op.region_id);
  if (!region) {
    await finishOperation(db, op, "ended", "منطقه هدف دیگر وجود ندارد.");
    return;
  }

  if (op.attacker_decision === "withdraw") {
    await finishOperation(db, op, "withdrawn", "نیروهای مهاجم عقب‌نشینی کردند.");
    return;
  }

  const committed = await all<{ unit_id: number; committed: number; type: string }>(
    db,
    `SELECT ou.unit_id, ou.committed, mu.type FROM operation_units ou
       JOIN military_units mu ON mu.id = ou.unit_id WHERE ou.operation_id = ?`,
    op.id,
  );
  const attackerUnits = await loadUnits(db, op.attacker_country_id);
  const committedUnits = committed
    .map((c) => {
      const row = attackerUnits.find((u) => u.id === c.unit_id);
      return row ? { ...row, committed: c.committed } : null;
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const defUnits = await loadUnits(db, op.defender_country_id);
  const defProfile = JSON.parse((await one<CountryRow>(db, "SELECT * FROM countries WHERE id = ?", op.defender_country_id))!.profile_json) as { steelCap: number };

  const stance = STANCES[op.stance] ?? STANCES.attrition!;
  const aDec = op.attacker_decision ?? "hold";
  const dDec = op.defender_decision ?? "hold";
  const aMod = (aDec === "press" ? 1.15 : aDec === "hold" ? 1.0 : 0.9) * stance.attack;
  const aLoss = (aDec === "press" ? 1.2 : aDec === "hold" ? 0.9 : 0.7) * stance.loss;
  const dMod = dDec === "counter" ? 1.15 : dDec === "fortify" ? 1.05 : 1.0;
  const dLoss = dDec === "counter" ? 1.2 : dDec === "fortify" ? 0.7 : 0.9;

  const tick = op.ticks + 1;
  const aRand = 0.85 + seededRandom(op.seed, tick, 1) * 0.3;
  const dRand = 0.85 + seededRandom(op.seed, tick, 2) * 0.3;

  const atkPower = battlePower(
    committedUnits.map((u) => ({ attack: unitDef(u.type).attack, defense: unitDef(u.type).defense, quantity: u.committed, readiness_bp: u.readiness_bp })),
    "attack",
    aMod,
    aRand,
  );
  const defBase = battlePower(
    defUnits.map((u) => ({ attack: unitDef(u.type).attack, defense: unitDef(u.type).defense, quantity: u.quantity, readiness_bp: u.readiness_bp })),
    "defense",
    dMod,
    dRand,
  );
  const kind = REGION_KINDS[region.kind] ?? REGION_KINDS.border!;
  const fort = 1 + region.fortification * 0.08;
  const defPower = Math.max(40, Math.round(defBase * kind.defense * fort * 1.15 * 0.45));

  const ratio = atkPower / Math.max(1, defPower);
  let deltaBp = Math.round((ratio - 1) * 900);
  deltaBp = Math.max(-450, Math.min(2000, deltaBp));
  const newControl = Math.max(0, region.control_bp - deltaBp);

  const atkLossRatio = Math.min(0.09, Math.max(0.008, 0.035 * (defPower / Math.max(1, atkPower)))) * aLoss;
  const defLossRatio = Math.min(0.08, Math.max(0.006, 0.03 * (atkPower / Math.max(1, defPower)))) * dLoss;

  let atkLost = 0;
  for (const u of committedUnits) {
    atkLost += await applyLosses(db, op.attacker_country_id, u.type, atkLossRatio);
  }
  let defLost = 0;
  for (const u of defUnits.filter((x) => x.quantity > 0)) {
    defLost += await applyLosses(db, op.defender_country_id, u.type, defLossRatio);
  }

  const exhausted = Math.min(10000, 200 + op.ticks * 40);
  await run(
    db,
    "UPDATE country_state SET war_exhaustion_bp = MIN(10000, war_exhaustion_bp + ?) WHERE country_id IN (?, ?)",
    exhausted,
    op.attacker_country_id,
    op.defender_country_id,
  );

  const won = newControl <= 0;
  await db.batch([
    db.prepare("UPDATE country_regions SET control_bp = ?, occupier_country_id = ? WHERE id = ?").bind(
      won ? 10000 : newControl,
      won ? op.attacker_country_id : null,
      region.id,
    ),
    db.prepare(
      `UPDATE operations SET ticks = ?, control_bp = ?, attacker_power = ?, defender_power = ?,
         attacker_losses = attacker_losses + ?, defender_losses = defender_losses + ?,
         attacker_decision = NULL, defender_decision = NULL
       WHERE id = ?`,
    ).bind(tick, won ? 0 : newControl, atkPower, defPower, atkLost, defLost, op.id),
    db.prepare(
      `INSERT OR IGNORE INTO battle_logs (operation_id, tick, attacker_power, defender_power, control_delta, attacker_losses, defender_losses, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(op.id, tick, atkPower, defPower, deltaBp, atkLost, defLost, won ? "region_captured" : null, iso(Date.now())),
  ]);

  if (won) {
    await finishOperation(db, { ...op, ticks: tick }, "won", `منطقه ${region.name_fa} تصرف شد.`);
    await notifyCountry(db, op.defender_country_id, "region_lost", 3, "از دست رفتن منطقه", `منطقه ${region.name_fa} اشغال شد.`, "military");
    await checkCapitulation(db, { ...op, ticks: tick });
    return;
  }
  if (tick >= 36) {
    await finishOperation(db, { ...op, ticks: tick }, "stalemate", "عملیات بدون تصرف کامل متوقف شد.");
  }
}

export async function tickDueOperations(db: D1Database, limit = 20): Promise<number> {
  const now = iso(Date.now());
  const due = await all<{ id: number; ticks: number }>(
    db,
    "SELECT id, ticks FROM operations WHERE status = 'active' AND next_tick_at <= ? ORDER BY next_tick_at LIMIT ?",
    now,
    limit,
  );
  let n = 0;
  for (const row of due) {
    for (let i = 0; i < 6; i++) {
      const op = await one<OperationRow>(db, "SELECT * FROM operations WHERE id = ? AND status = 'active'", row.id);
      if (!op) break;
      const before = op.ticks;
      await tickOperation(db, op.id);
      const after = await one<{ ticks: number }>(db, "SELECT ticks FROM operations WHERE id = ?", row.id);
      if (!after || after.ticks === before) break;
      n++;
      if (new Date(op.next_tick_at).getTime() > Date.now()) break;
    }
  }
  return n;
}

export async function setDecision(db: D1Database, countryId: number, opId: number, decision: string): Promise<void> {
  const op = await one<OperationRow>(db, "SELECT * FROM operations WHERE id = ? AND status = 'active'", opId);
  if (!op) throw new HTTPException(404, { message: "operation_not_found" });
  if (op.attacker_country_id === countryId) {
    if (!["press", "hold", "withdraw"].includes(decision)) throw new HTTPException(400, { message: "invalid_decision" });
    await run(db, "UPDATE operations SET attacker_decision = ? WHERE id = ?", decision, opId);
    return;
  }
  if (op.defender_country_id === countryId) {
    if (!["counter", "fortify"].includes(decision)) throw new HTTPException(400, { message: "invalid_decision" });
    await run(db, "UPDATE operations SET defender_decision = ? WHERE id = ?", decision, opId);
    return;
  }
  throw new HTTPException(403, { message: "not_participant" });
}

export async function currentWar(db: D1Database, a: number, b: number): Promise<number | null> {
  const row = await one<{ id: number }>(
    db,
    "SELECT id FROM wars WHERE status = 'active' AND ((attacker_country_id = ? AND defender_country_id = ?) OR (attacker_country_id = ? AND defender_country_id = ?)) LIMIT 1",
    a,
    b,
    b,
    a,
  );
  return row?.id ?? null;
}

export async function endWar(db: D1Database, a: number, b: number): Promise<void> {
  await run(
    db,
    "UPDATE wars SET status = 'ended', ended_at = ? WHERE status = 'active' AND ((attacker_country_id = ? AND defender_country_id = ?) OR (attacker_country_id = ? AND defender_country_id = ?))",
    iso(Date.now()),
    a,
    b,
    b,
    a,
  );
}
