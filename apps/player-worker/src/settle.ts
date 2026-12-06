import {
  BUILDINGS,
  ECON,
  TECHS,
  dailyFlows,
  modifiersFrom,
  controlFactor as computeControl,
  type BuildingKey,
  type CountryProfile,
  type DailyFlows,
  type ResourceKey,
} from "@dominion/core";
import { all, iso, one, run, type CountryRow, type StateRow } from "./db.js";
import { adjustReadiness, militaryUpkeep } from "./military.js";

export interface GameCtx {
  country: CountryRow;
  state: StateRow;
  profile: CountryProfile;
  buildings: { key: BuildingKey; level: number }[];
  techs: string[];
  control: number;
  militaryUpkeep: number;
  warExhaustionBp: number;
}

const RESOURCE_NET: Record<ResourceKey, keyof DailyFlows> = {
  oil: "oilNet",
  energy: "energyNet",
  food: "foodNet",
  steel: "steelProd",
  materials: "materialsProd",
};

export async function loadGame(db: D1Database, countryId: number): Promise<GameCtx | null> {
  const country = await one<CountryRow>(db, "SELECT * FROM countries WHERE id = ?", countryId);
  if (!country) return null;
  const state = await one<StateRow>(db, "SELECT * FROM country_state WHERE country_id = ?", countryId);
  if (!state) return null;
  const rows = await all<{ key: string; level: number }>(db, "SELECT key, level FROM buildings WHERE country_id = ?", countryId);
  const byKey = new Map(rows.map((r) => [r.key, r.level]));
  const buildings: { key: BuildingKey; level: number }[] = BUILDINGS.map((b) => ({
    key: b.key,
    level: byKey.get(b.key) ?? 0,
  }));
  const techs = (await all<{ tech_key: string }>(db, "SELECT tech_key FROM country_techs WHERE country_id = ?", countryId)).map((t) => t.tech_key);
  const regions = await all<{ control_bp: number; occupier_country_id: number | null }>(
    db,
    "SELECT control_bp, occupier_country_id FROM country_regions WHERE country_id = ?",
    countryId,
  );
  return {
    country,
    state,
    profile: JSON.parse(country.profile_json) as CountryProfile,
    buildings,
    techs,
    control: computeControl(regions, countryId),
    militaryUpkeep: await militaryUpkeep(db, countryId, state.economic_output || Math.round(country.gdp * 0.9)),
    warExhaustionBp: state.war_exhaustion_bp ?? 0,
  };
}

export function flowsFor(ctx: GameCtx): DailyFlows {
  const mods = modifiersFrom(ctx.buildings, ctx.techs);
  const exhaustion = Math.max(0.55, 1 - ctx.warExhaustionBp / 20000);
  return dailyFlows({
    gdp: ctx.state.economic_output || Math.round(ctx.country.gdp * 0.9),
    population: ctx.country.population,
    profile: ctx.profile,
    taxBp: ctx.state.tax_bp,
    satisfactionBp: ctx.state.satisfaction_bp,
    buildingLevels: ctx.buildings.reduce((s, b) => s + b.level, 0),
    mods,
    militaryUpkeep: ctx.militaryUpkeep,
    controlFactor: ctx.control * exhaustion,
  });
}

/** Finish construction/research whose timers elapsed. Idempotent. */
export async function completeDue(db: D1Database, countryId: number): Promise<void> {
  const now = iso(Date.now());
  const orders = await all<{ id: number; key: string; target_level: number }>(
    db,
    `SELECT id, key, target_level FROM construction_orders
      WHERE country_id = ? AND status = 'active' AND complete_at <= ?`,
    countryId,
    now,
  );
  for (const o of orders) {
    const ok = await run(
      db,
      "UPDATE construction_orders SET status = 'done' WHERE id = ? AND status = 'active'",
      o.id,
    );
    if (!ok.meta.changes) continue;
    await db
      .batch([
        db
          .prepare(
            `INSERT INTO buildings (country_id, key, level) VALUES (?, ?, ?)
             ON CONFLICT(country_id, key) DO UPDATE SET level = MAX(buildings.level, excluded.level)`,
          )
          .bind(countryId, o.key, o.target_level),
        db
          .prepare(
            `INSERT INTO game_events (category, severity, actor_country_id, template_key, payload_json, created_at)
             VALUES ('construction', 1, ?, 'construction.complete', ?, ?)`,
          )
          .bind(countryId, JSON.stringify({ building: o.key, level: o.target_level }), now),
      ])
      .catch(() => undefined);
  }

  const projects = await all<{ id: number; tech_key: string }>(
    db,
    `SELECT id, tech_key FROM research_projects
      WHERE country_id = ? AND status = 'active' AND complete_at <= ?`,
    countryId,
    now,
  );
  for (const p of projects) {
    const ok = await run(db, "UPDATE research_projects SET status = 'done' WHERE id = ? AND status = 'active'", p.id);
    if (!ok.meta.changes) continue;
    await db
      .batch([
        db
          .prepare("INSERT OR IGNORE INTO country_techs (country_id, tech_key, unlocked_at) VALUES (?, ?, ?)")
          .bind(countryId, p.tech_key, now),
        db
          .prepare(
            `INSERT INTO game_events (category, severity, actor_country_id, template_key, payload_json, created_at)
             VALUES ('research', 1, ?, 'research.complete', ?, ?)`,
          )
          .bind(countryId, JSON.stringify({ tech: p.tech_key }), now),
      ])
      .catch(() => undefined);
  }
}

export interface SettleResult {
  applied: boolean;
  flows?: DailyFlows;
  hours?: number;
}

/**
 * Accrue production, consumption and budget from elapsed real time.
 * Guarded by the previous last_settled_at so concurrent requests cannot double-apply.
 */
export async function settleCountry(db: D1Database, countryId: number): Promise<SettleResult> {
  const ctx = await loadGame(db, countryId);
  if (!ctx) return { applied: false };

  const last = new Date(ctx.state.last_settled_at).getTime();
  const now = Date.now();
  const elapsedMs = Math.min(Math.max(0, now - last), 72 * 3600_000);
  if (elapsedMs < 30_000) return { applied: false, flows: flowsFor(ctx) };

  const hours = elapsedMs / 3600_000;
  const days = hours / 24;
  const flows = flowsFor(ctx);
  const newLast = iso(now);

  const treasuryDelta = Math.round(flows.net * days);

  // Stability / satisfaction drift
  const foodShort = flows.foodNet < 0;
  const energyShort = flows.energyNet < 0;
  let stability = ctx.state.stability_bp;
  let satisfaction = ctx.state.satisfaction_bp;
  if (foodShort) satisfaction -= Math.ceil(80 * days);
  if (energyShort) stability -= Math.ceil(60 * days);
  if (ctx.state.treasury + treasuryDelta < 0) stability -= Math.ceil(70 * days);
  if (ctx.warExhaustionBp > 3000) stability -= Math.ceil(40 * days);
  if (!foodShort && !energyShort && ctx.state.treasury + treasuryDelta >= 0) {
    if (stability < 6000) stability += Math.ceil(20 * days);
    if (satisfaction < 6000) satisfaction += Math.ceil(20 * days);
  }
  const output = ctx.state.economic_output || Math.round(ctx.country.gdp * 0.9);
  const buildingLevels = ctx.buildings.reduce((sum, b) => sum + b.level, 0);
  const growthPerDay = 0.00004 + buildingLevels * 0.000012 + (stability - 6000) * 0.0000004 - ctx.warExhaustionBp * 0.0000004;
  const newOutput = Math.max(
    Math.round(ctx.country.gdp * 0.3),
    Math.round(output * (1 + Math.max(-0.002, Math.min(0.012, growthPerDay)) * Math.min(3, days))),
  );
  const newExhaustion = Math.max(0, Math.round(ctx.warExhaustionBp - 120 * Math.min(3, days)));
  let deficitDays = ctx.state.deficit_days ?? 0;
  if (ctx.state.treasury + treasuryDelta < 0) {
    deficitDays += Math.ceil(days);
    stability -= Math.ceil(55 * days);
    satisfaction -= Math.ceil(35 * days);
  } else deficitDays = 0;

  stability = Math.max(0, Math.min(10000, stability));
  satisfaction = Math.max(0, Math.min(10000, satisfaction));

  const resources = Object.keys(RESOURCE_NET) as ResourceKey[];
  const deltas: { key: ResourceKey; delta: number }[] = resources.map((key) => {
    const perDay = flows[RESOURCE_NET[key]] as number;
    return { key, delta: Math.round(perDay * days * 1000) };
  });

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE country_state
            SET treasury = treasury + ?, stability_bp = ?, satisfaction_bp = ?, economic_output = ?, deficit_days = ?,
                war_exhaustion_bp = ?, last_settled_at = ?, updated_at = ?
          WHERE country_id = ? AND last_settled_at = ?`,
      )
      .bind(treasuryDelta, stability, satisfaction, newOutput, deficitDays, newExhaustion, newLast, newLast, countryId, ctx.state.last_settled_at),
  ];

  for (const d of deltas) {
    if (d.delta === 0) continue;
    stmts.push(
      db
        .prepare(
          `UPDATE country_resources
              SET amount = MAX(0, amount + ?)
            WHERE country_id = ? AND resource = ?
              AND (SELECT last_settled_at FROM country_state WHERE country_id = ?) = ?`,
        )
        .bind(d.delta, countryId, d.key, countryId, newLast),
    );
    stmts.push(
      db
        .prepare(
          `INSERT INTO resource_ledger (country_id, resource, delta, reason, created_at)
           SELECT ?, ?, ?, 'production', ?
            WHERE (SELECT last_settled_at FROM country_state WHERE country_id = ?) = ?`,
        )
        .bind(countryId, d.key, d.delta, newLast, countryId, newLast),
    );
  }

  if (treasuryDelta !== 0) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO financial_ledger (country_id, account, direction, amount, reason, created_at)
           SELECT ?, 'treasury', ?, ?, 'budget.continuous', ?
            WHERE (SELECT last_settled_at FROM country_state WHERE country_id = ?) = ?`,
        )
        .bind(countryId, treasuryDelta >= 0 ? "credit" : "debit", Math.abs(treasuryDelta), newLast, countryId, newLast),
    );
  }

  const [first] = await db.batch(stmts);
  const applied = Boolean(first?.meta?.changes);
  if (applied && days >= 0.5) {
    await adjustReadiness(db, countryId, ctx.state.treasury < 0 ? -80 : 40).catch(() => undefined);
  }
  return { applied, flows, hours };
}

export async function settleAndComplete(db: D1Database, countryId: number): Promise<SettleResult> {
  await completeDue(db, countryId);
  return settleCountry(db, countryId);
}

export { TECHS, BUILDINGS };


/** Once a day: immutable accounting snapshot + military upkeep readiness + exhaustion decay. */
export async function dailySnapshot(db: D1Database, day: string): Promise<number> {
  const rows = await all<{ country_id: number }>(db, "SELECT country_id FROM country_state");
  let n = 0;
  for (const row of rows) {
    const ctx = await loadGame(db, row.country_id);
    if (!ctx) continue;
    const flows = flowsFor(ctx);
    const inserted = await run(
      db,
      `INSERT OR IGNORE INTO budget_settlements (country_id, day, revenue, costs, net, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      row.country_id,
      day,
      Math.round(flows.revenue),
      Math.round(flows.costs),
      Math.round(flows.net),
      iso(Date.now()),
    );
    if (!inserted.meta.changes) continue;
    n++;
    if (ctx.state.treasury < 0) await adjustReadiness(db, row.country_id, -150);
    else if (ctx.state.treasury < flows.costs * 2) await adjustReadiness(db, row.country_id, 10);
    else await adjustReadiness(db, row.country_id, 45);
    await run(
      db,
      "UPDATE country_state SET war_exhaustion_bp = MAX(0, war_exhaustion_bp - 120) WHERE country_id = ?",
      row.country_id,
    );
  }
  return n;
}
