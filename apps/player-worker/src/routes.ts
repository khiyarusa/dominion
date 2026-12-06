import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { ZodError } from "zod";
import {
  BUILDINGS,
  RESOURCES,
  TECHS,
  buildingCost,
  clampTax,
  hmacHex,
  KDF_ITERATIONS,
  randomHex,
  safeEqualHex,
  sha256Hex,
  techCost,
  unitCost,
  UNITS,
  type UnitKey,
  registerSchema,
  loginSchema,
  taxSchema,
  buildSchema,
  researchSchema,
  orderSchema,
  type BuildingKey,
  type ResourceKey,
} from "@dominion/core";
import { all, iso, one, run, type CountryRow, type StateRow, type UserRow } from "./db.js";
import { createSession, destroySession, requireUser, assertCsrf, loadSession, rateLimit, type App } from "./session.js";
import { completeDue, dailySnapshot, flowsFor, loadGame, settleCountry } from "./settle.js";
import { cancelOrder, getBook, placeOrder } from "./market.js";
import { loadUnits, recruit, summarize } from "./military.js";
import { getRegions, launchOperation, setDecision, tickDueOperations } from "./war.js";
import { createAlliance, createOffer, joinAlliance, leaveAlliance, listAlliances, listDiplomacy, respondOffer } from "./diplomacy.js";
import { notifyCountry, unreadCount } from "./notify.js";
import { isPaused } from "./pause.js";
import { COUNTRY_BY_CODE, importPremium } from "@dominion/core";
import { deleteMessage, listMessages, postMessage, reportMessage, resolveChannel } from "./chat.js";

export const routes = new Hono<App>();

const ok = (c: any, data: unknown, status = 200) => c.json({ ok: true, data }, status);
const fail = (c: any, error: string, status = 400) => c.json({ ok: false, error }, status);
const now = () => iso(Date.now());

function publicUser(u: UserRow) {
  return { id: u.public_id, handle: u.handle, displayName: u.display_name, reputation: u.reputation, createdAt: u.created_at };
}

async function ownedCountry(db: D1Database, userId: number): Promise<CountryRow | null> {
  return one<CountryRow>(db, "SELECT * FROM countries WHERE owner_id = ?", userId);
}

async function requireCountry(c: any): Promise<{ user: UserRow; country: CountryRow }> {
  const { user } = await requireUser(c);
  const country = await ownedCountry(c.env.DB, user.id);
  if (!country) throw new HTTPException(409, { message: "no_country" });
  return { user, country };
}

async function withIdempotency(c: any, endpoint: string, fn: () => Promise<{ status: number; data: unknown }>) {
  const { user } = await requireUser(c);
  const clientKey = c.req.header("idempotency-key");
  if (!clientKey || clientKey.length < 8) throw new HTTPException(400, { message: "idempotency_key_required" });
  const key = `${user.id}:${endpoint}:${clientKey}`;
  const existing = await one<{ response_json: string; status_code: number }>(
    c.env.DB,
    "SELECT response_json, status_code FROM idempotency WHERE key = ?",
    key,
  );
  if (existing) return c.json(JSON.parse(existing.response_json), existing.status_code as 200);
  const result = await fn();
  if (result.status >= 400) {
    const err = (result.data as { error?: string })?.error ?? "command_failed";
    return c.json({ ok: false, error: err }, result.status as 400);
  }
  const body = { ok: true, data: result.data };
  await run(
    c.env.DB,
    `INSERT OR IGNORE INTO idempotency (key, user_id, status_code, response_json, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    key,
    user.id,
    result.status,
    JSON.stringify(body),
    now(),
    iso(Date.now() + 7 * 86400_000),
  );
  return c.json(body, result.status as 200);
}

/* ---------------------------------------------------------------- auth */

routes.get("/api/auth/params", async (c) => {
  const handle = (c.req.query("handle") ?? "").trim().toLowerCase();
  const user = handle ? await one<{ salt: string; kdf_iterations: number }>(
    c.env.DB,
    "SELECT salt, kdf_iterations FROM users WHERE handle = ?",
    handle,
  ) : null;
  const salt = user?.salt ?? (await sha256Hex(`fake:${c.env.AUTH_PEPPER}:${handle}`)).slice(0, 32);
  return ok(c, { salt, iterations: user?.kdf_iterations ?? KDF_ITERATIONS });
});

routes.post("/api/auth/register", async (c) => {
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  const left = await rateLimit(c.env.DB, `reg:${ip}`, 10, 3600);
  if (left <= 0) return fail(c, "rate_limited", 429);
  const body = await c.req.json().catch(() => null);
  if (!body) return fail(c, "bad_json", 400);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_input", 400);
  const { handle, displayName, salt, iterations, authKey } = parsed.data;
  const exists = await one<{ id: number }>(c.env.DB, "SELECT id FROM users WHERE handle = ?", handle);
  if (exists) return fail(c, "handle_taken", 409);
  const authHash = await hmacHex(c.env.AUTH_PEPPER, `${salt}:${authKey}`);
  const publicId = randomHex(8).toUpperCase();
  const createdAt = now();
  const inserted = await one<{ id: number }>(
    c.env.DB,
    `INSERT INTO users (public_id, handle, display_name, auth_hash, salt, kdf_iterations, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    publicId,
    handle,
    displayName,
    authHash,
    salt,
    iterations,
    createdAt,
    createdAt,
  );
  const userId = inserted!.id;
  const csrf = await createSession(c, userId);
  const user = await one<UserRow>(c.env.DB, "SELECT * FROM users WHERE id = ?", userId);
  return ok(c, { user: publicUser(user!), csrf }, 201);
});

routes.post("/api/auth/login", async (c) => {
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  const body = await c.req.json().catch(() => null);
  if (!body) return fail(c, "bad_json", 400);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_input", 400);
  const { handle, authKey } = parsed.data;
  const left = await rateLimit(c.env.DB, `login:${handle}:${ip}`, 10, 900);
  if (left <= 0) return fail(c, "rate_limited", 429);
  const user = await one<UserRow>(c.env.DB, "SELECT * FROM users WHERE handle = ?", handle);
  if (!user) return fail(c, "invalid_credentials", 401);
  if (user.status !== "active") return fail(c, "account_restricted", 403);
  const expected = await hmacHex(c.env.AUTH_PEPPER, `${user.salt}:${authKey}`);
  if (!safeEqualHex(expected, user.auth_hash)) return fail(c, "invalid_credentials", 401);
  await run(c.env.DB, "UPDATE users SET last_seen_at = ? WHERE id = ?", now(), user.id);
  const csrf = await createSession(c, user.id);
  return ok(c, { user: publicUser(user), csrf });
});

routes.post("/api/auth/logout", async (c) => {
  const s = await loadSession(c);
  if (s) {
    assertCsrf(c, s.session.csrf);
    await destroySession(c);
  }
  return ok(c, { ok: true });
});

routes.get("/api/me", async (c) => {
  const s = await loadSession(c);
  if (!s) return ok(c, { user: null });
  const country = await ownedCountry(c.env.DB, s.user.id);
  return ok(c, {
    user: publicUser(s.user),
    csrf: s.session.csrf,
    unread: await unreadCount(c.env.DB, s.user.id),
    tutorialDone: Boolean((s.user as unknown as { tutorial_done?: number }).tutorial_done),
    country: country ? { id: country.id, code: country.code, iso2: country.iso2, nameFa: country.name_fa } : null,
  });
});

/* ------------------------------------------------------------ countries */

routes.get("/api/countries", async (c) => {
  const s = await loadSession(c);
  const rows = await all<CountryRow & { owner_handle: string | null }>(
    c.env.DB,
    `SELECT c.*, u.handle AS owner_handle FROM countries c LEFT JOIN users u ON u.id = c.owner_id
      ORDER BY c.name_fa ASC`,
  );
  const data = rows.map((r) => ({
    id: r.id,
    code: r.code,
    iso2: r.iso2,
    nameFa: r.name_fa,
    nameEn: r.name_en,
    continent: r.continent,
    population: r.population,
    gdp: r.gdp,
    profile: JSON.parse(r.profile_json),
    owner: r.owner_handle,
    status: r.status,
  }));
  return ok(c, { countries: data, me: s ? publicUser(s.user) : null });
});

routes.post("/api/countries/:id/claim", async (c) => {
  const { user } = await requireUser(c);
  if (!c.req.header("x-csrf")) return fail(c, "csrf_missing", 403);
  const s = await loadSession(c);
  assertCsrf(c, s!.session.csrf);
  const left = await rateLimit(c.env.DB, `claim:${user.id}`, 5, 600);
  if (left <= 0) return fail(c, "rate_limited", 429);
  if (await isPaused(c.env.DB)) return fail(c, "world_paused", 423);

  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) return fail(c, "invalid_input", 400);
  const already = await ownedCountry(c.env.DB, user.id);
  if (already) return fail(c, "already_owns_country", 409);

  const claim = await run(
    c.env.DB,
    `UPDATE countries SET owner_id = ?, status = 'owned', claimed_at = ?, version = version + 1
      WHERE id = ? AND owner_id IS NULL`,
    user.id,
    now(),
    id,
  );
  if (!claim.meta.changes) return fail(c, "already_claimed", 409);

  const country = await one<CountryRow>(c.env.DB, "SELECT * FROM countries WHERE id = ?", id);
  if (!country) return fail(c, "not_found", 404);
  const profile = JSON.parse(country.profile_json);
  const treasury = Math.round(country.gdp * 0.02);

  const seed: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO country_state (country_id, treasury, debt, stability_bp, satisfaction_bp, tax_bp, last_settled_at, updated_at)
       VALUES (?, ?, 0, 6000, 6000, 1800, ?, ?)`,
    ).bind(id, treasury, now(), now()),
  ];
  const stock: Record<ResourceKey, number> = {
    oil: Math.round(profile.oilCap * 20 * 1000),
    energy: Math.round(profile.energyCap * 20 * 1000),
    food: Math.round(profile.foodCap * 20 * 1000),
    steel: Math.round(profile.steelCap * 10 * 1000),
    aluminium: Math.round(profile.aluCap * 10 * 1000),
    rare_minerals: Math.round(profile.rareCap * 10 * 1000),
  };
  for (const r of RESOURCES) {
    seed.push(
      c.env.DB.prepare("INSERT INTO country_resources (country_id, resource, amount) VALUES (?, ?, ?)").bind(id, r.key, stock[r.key]),
    );
  }
  for (const b of BUILDINGS) {
    seed.push(c.env.DB.prepare("INSERT INTO buildings (country_id, key, level) VALUES (?, ?, 0)").bind(id, b.key));
  }
  seed.push(
    c.env.DB.prepare("INSERT INTO ownership_history (country_id, user_id, started_at) VALUES (?, ?, ?)").bind(id, user.id, now()),
  );
  seed.push(
    c.env.DB.prepare(
      `INSERT INTO game_events (category, severity, actor_country_id, template_key, payload_json, created_at)
       VALUES ('world', 2, ?, 'country.claimed', ?, ?)`,
    ).bind(id, JSON.stringify({ country: country.name_fa, user: user.handle }), now()),
  );
  const prior = await one<{ s: number }>(
    c.env.DB,
    "SELECT COALESCE(SUM(CASE direction WHEN 'credit' THEN amount ELSE -amount END),0) AS s FROM financial_ledger WHERE country_id = ?",
    id,
  );
  if ((prior?.s ?? 0) !== 0) {
    seed.push(
      c.env.DB.prepare(
        `INSERT INTO financial_ledger (country_id, account, direction, amount, reason, created_at)
         VALUES (?, 'reset', ?, ?, 'state.reset', ?)`,
      ).bind(id, (prior?.s ?? 0) > 0 ? "debit" : "credit", Math.abs(prior?.s ?? 0), now()),
    );
  }
  seed.push(
    c.env.DB.prepare(
      `INSERT INTO financial_ledger (country_id, account, direction, amount, reason, created_at)
       VALUES (?, 'treasury', 'credit', ?, 'state.initial', ?)`,
    ).bind(id, treasury, now()),
  );
  try {
    await c.env.DB.batch(seed);
  } catch (e) {
    await run(c.env.DB, "UPDATE countries SET owner_id = NULL, status = 'unowned', claimed_at = NULL WHERE id = ? AND owner_id = ?", id, user.id).catch(() => undefined);
    throw e;
  }
  return ok(c, { countryId: id }, 201);
});

/* -------------------------------------------------------------- economy */

routes.get("/api/country", async (c) => {
  const { user, country } = await requireCountry(c);
  const res = await settleCountry(c.env.DB, country.id);
  const ctx = await loadGame(c.env.DB, country.id);
  if (!ctx) return fail(c, "state_missing", 500);
  const flows = res.flows ?? flowsFor(ctx);
  return ok(c, {
    user: publicUser(user),
    country: {
      id: country.id, code: country.code, iso2: country.iso2,
      nameFa: country.name_fa, nameEn: country.name_en, continent: country.continent,
      population: country.population, gdp: country.gdp,
    },
    state: {
      treasury: ctx.state.treasury, debt: ctx.state.debt,
      stabilityBp: ctx.state.stability_bp, satisfactionBp: ctx.state.satisfaction_bp,
      taxBp: ctx.state.tax_bp, lastSettledAt: ctx.state.last_settled_at,
    },
    flows,
  });
});

routes.get("/api/dashboard", async (c) => {
  const { country } = await requireCountry(c);
  await tickDueOperations(c.env.DB, 5);
  await completeDue(c.env.DB, country.id);
  const res = await settleCountry(c.env.DB, country.id);
  const ctx = await loadGame(c.env.DB, country.id);
  if (!ctx) return fail(c, "state_missing", 500);
  const flows = res.flows ?? flowsFor(ctx);

  const resRows = await all<{ resource: string; amount: number }>(
    c.env.DB,
    "SELECT resource, amount FROM country_resources WHERE country_id = ?",
    country.id,
  );
  const byRes = new Map(resRows.map((r) => [r.resource, r.amount]));
  const netOf: Record<ResourceKey, number> = {
    oil: flows.oilNet,
    energy: flows.energyNet,
    food: flows.foodNet,
    steel: flows.steelProd,
    aluminium: flows.aluProd,
    rare_minerals: flows.rareProd,
  };
  const resources = RESOURCES.map((r) => {
    const amount = byRes.get(r.key) ?? 0;
    const net = netOf[r.key];
    const units = amount / 1000;
    const cover = net >= 0 ? null : units / Math.max(0.001, Math.abs(net));
    return { key: r.key, fa: r.fa, unit: r.unit, amount, netPerDay: net, daysCover: cover };
  });

  const orders = await all<{ id: number; key: string; target_level: number; complete_at: string; cost_money: number }>(
    c.env.DB,
    "SELECT id, key, target_level, complete_at, cost_money FROM construction_orders WHERE country_id = ? AND status = 'active'",
    country.id,
  );
  const research = await one<{ tech_key: string; complete_at: string; started_at: string }>(
    c.env.DB,
    "SELECT tech_key, complete_at, started_at FROM research_projects WHERE country_id = ? AND status = 'active'",
    country.id,
  );
  const events = await all<{ id: number; category: string; template_key: string; payload_json: string; created_at: string }>(
    c.env.DB,
    "SELECT id, category, template_key, payload_json, created_at FROM game_events WHERE visibility = 'public' ORDER BY id DESC LIMIT 8",
  );
  const owned = await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM countries WHERE status = 'owned'");
  const rank = await one<{ n: number }>(
    c.env.DB,
    "SELECT COUNT(*) + 1 AS n FROM countries WHERE status = 'owned' AND gdp > ?",
    country.gdp,
  );
  const built = await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM buildings WHERE country_id = ? AND level > 0", country.id);
  const army = await one<{ n: number }>(c.env.DB, "SELECT COALESCE(SUM(quantity),0) AS n FROM military_units WHERE country_id = ?", country.id);
  const traded = await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM market_orders WHERE country_id = ?", country.id);
  const onboarding = {
    built: (built?.n ?? 0) > 0,
    army: (army?.n ?? 0) > 0,
    traded: (traded?.n ?? 0) > 0,
    researched: ctx.techs.length > 0,
  };

  const alerts: { severity: "critical" | "warning" | "info"; fa: string; hint: string }[] = [];
  if (flows.energyNet < 0) alerts.push({ severity: "critical", fa: "کمبود انرژی", hint: "صنعت با ظرفیت کاهش‌یافته کار می‌کند. نیروگاه بسازید." });
  if (flows.foodNet < 0) alerts.push({ severity: "critical", fa: "کمبود غذا", hint: "رضایت ملی در حال کاهش است." });
  if (ctx.state.treasury < 0) alerts.push({ severity: "critical", fa: "کسری خزانه", hint: "پایداری سیاسی آسیب می‌بیند." });
  if (ctx.state.stability_bp < 3000) alerts.push({ severity: "warning", fa: "پایداری شکننده", hint: "مالیات یا تأمین غذا را بازبینی کنید." });
  if (alerts.length === 0 && orders.length === 0 && !research) {
    alerts.push({ severity: "info", fa: "ظرفیت بیکار", hint: "یک پروژه ساخت یا پژوهش آغاز کنید." });
  }

  return ok(c, {
    country: {
      id: country.id, code: country.code, iso2: country.iso2, nameFa: country.name_fa, nameEn: country.name_en,
      continent: country.continent, population: country.population, gdp: country.gdp,
    },
    state: {
      treasury: ctx.state.treasury, debt: ctx.state.debt,
      stabilityBp: ctx.state.stability_bp, satisfactionBp: ctx.state.satisfaction_bp,
      taxBp: ctx.state.tax_bp, lastSettledAt: ctx.state.last_settled_at,
    },
    flows,
    resources,
    orders,
    research: research ? { tech: research.tech_key, startedAt: research.started_at, completeAt: research.complete_at } : null,
    alerts,
    news: events.map((e) => ({ id: e.id, category: e.category, template: e.template_key, payload: JSON.parse(e.payload_json), at: e.created_at })),
    world: { owned: owned?.n ?? 0, total: 196, rank: rank?.n ?? null },
    currency: {
      code: COUNTRY_BY_CODE.get(country.code)?.currency ?? "USD",
      fxBp: ctx.state.fx_bp,
      inflationBp: ctx.state.inflation_bp,
      localPerCredit: Math.round((10000 / Math.max(1, ctx.state.fx_bp)) * 100) / 100,
    },
    onboarding,
    modifiers: {
      energy: flows.energyProd,
      ...Object.fromEntries(TECHS.filter((t) => ctx.techs.includes(t.key)).map((t) => [t.key, true])),
    },
    techs: ctx.techs,
    buildings: ctx.buildings,
  });
});

routes.post("/api/tax", async (c) => {
  const s = await loadSession(c);
  if (!s) return fail(c, "unauthenticated", 401);
  assertCsrf(c, s.session.csrf);
  const body = await c.req.json().catch(() => null);
  const parsed = taxSchema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_input", 400);
  const country = await ownedCountry(c.env.DB, s.user.id);
  if (!country) return fail(c, "no_country", 409);
  await run(c.env.DB, "UPDATE country_state SET tax_bp = ?, updated_at = ? WHERE country_id = ?", clampTax(parsed.data.taxBp), now(), country.id);
  return ok(c, { taxBp: clampTax(parsed.data.taxBp) });
});

/* ---------------------------------------------------------- construction */

routes.get("/api/buildings", async (c) => {
  const { country } = await requireCountry(c);
  await completeDue(c.env.DB, country.id);
  const ctx = await loadGame(c.env.DB, country.id);
  if (!ctx) return fail(c, "state_missing", 500);
  const orders = await all<{ key: string; target_level: number; complete_at: string }>(
    c.env.DB,
    "SELECT key, target_level, complete_at FROM construction_orders WHERE country_id = ? AND status = 'active'",
    country.id,
  );
  const catalogue = BUILDINGS.map((b) => ({
    ...b,
    cost: buildingCost(b, ctx.profile, country.gdp, ctx.buildings.find((x) => x.key === b.key)?.level ?? 0, ctx.state.fx_bp),
    level: ctx.buildings.find((x) => x.key === b.key)?.level ?? 0,
    active: orders.find((o) => o.key === b.key) ?? null,
  }));
  return ok(c, { catalogue, profile: ctx.profile, treasury: ctx.state.treasury });
});

routes.post("/api/buildings", async (c) => {
  return withIdempotency(c, "build", async () => {
    const { user } = await requireUser(c);
    const country = await ownedCountry(c.env.DB, user.id);
    if (!country) return { status: 409, data: { error: "no_country" } };
    const body = await c.req.json().catch(() => null);
    const parsed = buildSchema.safeParse(body);
    if (!parsed.success) return { status: 400, data: { error: "invalid_input" } };
    if (await isPaused(c.env.DB)) return { status: 423, data: { error: "world_paused" } };
    const key = parsed.data.building as BuildingKey;
    const def = BUILDINGS.find((b) => b.key === key);
    if (!def) return { status: 400, data: { error: "unknown_building" } };

    const ctx = await loadGame(c.env.DB, country.id);
    if (!ctx) return { status: 500, data: { error: "state_missing" } };
    const level = ctx.buildings.find((b) => b.key === key)?.level ?? 0;
    if (level >= 5) return { status: 400, data: { error: "max_level" } };
    const active = await one<{ id: number }>(
      c.env.DB,
      "SELECT id FROM construction_orders WHERE country_id = ? AND key = ? AND status = 'active'",
      country.id,
      key,
    );
    if (active) return { status: 409, data: { error: "already_building" } };

    const cost = buildingCost(def, ctx.profile, country.gdp, level, ctx.state.fx_bp);
    const steel = await one<{ amount: number }>(c.env.DB, "SELECT amount FROM country_resources WHERE country_id = ? AND resource = 'steel'", country.id);
    const rare = await one<{ amount: number }>(c.env.DB, "SELECT amount FROM country_resources WHERE country_id = ? AND resource = 'rare_minerals'", country.id);
    if (ctx.state.treasury < cost.money) return { status: 400, data: { error: "insufficient_funds" } };
    if ((steel?.amount ?? 0) < cost.steel) return { status: 400, data: { error: "insufficient_steel" } };
    if ((rare?.amount ?? 0) < cost.rare) return { status: 400, data: { error: "insufficient_rare" } };

    const completeAt = iso(Date.now() + cost.hours * 3600_000);
    try {
      const results = await c.env.DB.batch([
        c.env.DB.prepare("UPDATE country_state SET treasury = treasury - ?, updated_at = ? WHERE country_id = ? AND treasury >= ?")
          .bind(cost.money, now(), country.id, cost.money),
        c.env.DB.prepare("UPDATE country_resources SET amount = amount - ? WHERE country_id = ? AND resource = 'steel' AND amount >= ?")
          .bind(cost.steel, country.id, cost.steel),
        c.env.DB.prepare("UPDATE country_resources SET amount = amount - ? WHERE country_id = ? AND resource = 'rare_minerals' AND amount >= ?")
          .bind(cost.rare, country.id, cost.rare),
        c.env.DB.prepare(
          `INSERT INTO construction_orders (public_id, country_id, key, target_level, cost_money, cost_steel, cost_rare, started_at, complete_at, idempotency_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(randomHex(6), country.id, key, level + 1, cost.money, cost.steel, cost.rare, now(), completeAt, c.req.header("idempotency-key")),
        c.env.DB.prepare(
          `INSERT INTO game_events (category, severity, actor_country_id, template_key, payload_json, created_at)
           VALUES ('construction', 1, ?, 'construction.start', ?, ?)`,
        ).bind(country.id, JSON.stringify({ building: key, level: level + 1 }), now()),
      ]);
      const moneyOk = Boolean(results[0]?.meta?.changes);
      const steelOk = cost.steel === 0 || Boolean(results[1]?.meta?.changes);
      const rareOk = cost.rare === 0 || Boolean(results[2]?.meta?.changes);
      if (!moneyOk || !steelOk || !rareOk) {
        const refunds: D1PreparedStatement[] = [
          c.env.DB.prepare("DELETE FROM construction_orders WHERE country_id = ? AND idempotency_key = ?").bind(country.id, c.req.header("idempotency-key")),
        ];
        if (moneyOk) refunds.push(c.env.DB.prepare("UPDATE country_state SET treasury = treasury + ? WHERE country_id = ?").bind(cost.money, country.id));
        if (steelOk) refunds.push(c.env.DB.prepare("UPDATE country_resources SET amount = amount + ? WHERE country_id = ? AND resource = 'steel'").bind(cost.steel, country.id));
        if (rareOk) refunds.push(c.env.DB.prepare("UPDATE country_resources SET amount = amount + ? WHERE country_id = ? AND resource = 'rare_minerals'").bind(cost.rare, country.id));
        await c.env.DB.batch(refunds);
        return { status: 400, data: { error: "insufficient_resources" } };
      }
      await run(c.env.DB,
        "INSERT INTO financial_ledger (country_id, account, direction, amount, reason, created_at) VALUES (?, 'construction', 'debit', ?, 'construction.order', ?)",
        country.id, cost.money, now());
    } catch {
      return { status: 409, data: { error: "conflict" } };
    }
    return { status: 201, data: { building: key, completeAt, cost } };
  });
});

/* -------------------------------------------------------------- research */

routes.get("/api/research", async (c) => {
  const { country } = await requireCountry(c);
  await completeDue(c.env.DB, country.id);
  const ctx = await loadGame(c.env.DB, country.id);
  if (!ctx) return fail(c, "state_missing", 500);
  const active = await one<{ tech_key: string; complete_at: string; started_at: string }>(
    c.env.DB,
    "SELECT tech_key, complete_at, started_at FROM research_projects WHERE country_id = ? AND status = 'active'",
    country.id,
  );
  return ok(c, {
    active: active ? { tech: active.tech_key, completeAt: active.complete_at, startedAt: active.started_at } : null,
    unlocked: ctx.techs,
    catalogue: TECHS.map((t) => ({ ...t, cost: techCost(t, country.gdp, ctx.state.fx_bp), unlocked: ctx.techs.includes(t.key) })),
    treasury: ctx.state.treasury,
  });
});

routes.post("/api/research", async (c) => {
  return withIdempotency(c, "research", async () => {
    const { user } = await requireUser(c);
    const country = await ownedCountry(c.env.DB, user.id);
    if (!country) return { status: 409, data: { error: "no_country" } };
    const body = await c.req.json().catch(() => null);
    const parsed = researchSchema.safeParse(body);
    if (!parsed.success) return { status: 400, data: { error: "invalid_input" } };
    if (await isPaused(c.env.DB)) return { status: 423, data: { error: "world_paused" } };
    const def = TECHS.find((t) => t.key === parsed.data.tech);
    if (!def) return { status: 400, data: { error: "unknown_tech" } };
    const ctx = await loadGame(c.env.DB, country.id);
    if (!ctx) return { status: 500, data: { error: "state_missing" } };
    if (ctx.techs.includes(def.key)) return { status: 409, data: { error: "already_unlocked" } };
    const active = await one<{ id: number }>(c.env.DB, "SELECT id FROM research_projects WHERE country_id = ? AND status = 'active'", country.id);
    if (active) return { status: 409, data: { error: "research_in_progress" } };
    const cost = techCost(def, country.gdp, ctx.state.fx_bp);
    if (ctx.state.treasury < cost.money) return { status: 400, data: { error: "insufficient_funds" } };
    const completeAt = iso(Date.now() + cost.hours * 3600_000);
    try {
      const results = await c.env.DB.batch([
        c.env.DB.prepare("UPDATE country_state SET treasury = treasury - ?, updated_at = ? WHERE country_id = ? AND treasury >= ?")
          .bind(cost.money, now(), country.id, cost.money),
        c.env.DB.prepare(
          `INSERT INTO research_projects (country_id, tech_key, cost_money, started_at, complete_at, idempotency_key)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).bind(country.id, def.key, cost.money, now(), completeAt, c.req.header("idempotency-key")),
      ]);
      if (!results[0]?.meta?.changes) {
        await run(c.env.DB, "DELETE FROM research_projects WHERE country_id = ? AND idempotency_key = ?", country.id, c.req.header("idempotency-key"));
        return { status: 400, data: { error: "insufficient_funds" } };
      }
      await run(c.env.DB,
        "INSERT INTO financial_ledger (country_id, account, direction, amount, reason, created_at) VALUES (?, 'research', 'debit', ?, 'research.start', ?)",
        country.id, cost.money, now());
    } catch {
      return { status: 409, data: { error: "conflict" } };
    }
    return { status: 201, data: { tech: def.key, completeAt, cost } };
  });
});

/* ---------------------------------------------------------------- market */

routes.get("/api/market", async (c) => {
  const { country } = await requireCountry(c);
  const resource = (c.req.query("resource") ?? "steel") as ResourceKey;
  if (!RESOURCES.some((r) => r.key === resource)) return fail(c, "unknown_resource", 400);
  const book = await getBook(c.env.DB, resource);
  const mine = await all<{ id: number; side: string; price: number; quantity: number; filled: number; status: string }>(
    c.env.DB,
    "SELECT id, side, price, quantity, filled, status FROM market_orders WHERE country_id = ? AND resource = ? AND status IN ('open','partial') ORDER BY id DESC",
    country.id,
    resource,
  );
  const balances = await all<{ resource: string; amount: number }>(c.env.DB, "SELECT resource, amount FROM country_resources WHERE country_id = ?", country.id);
  const st = await one<{ treasury: number; fx_bp: number }>(c.env.DB, "SELECT treasury, fx_bp FROM country_state WHERE country_id = ?", country.id);
  return ok(c, {
    resource, book, mine, balances, feeBp: 60, treasury: st?.treasury ?? 0,
    currency: { code: COUNTRY_BY_CODE.get(country.code)?.currency ?? "USD", fxBp: st?.fx_bp ?? 10000, localPerCredit: Math.round((10000 / Math.max(1, st?.fx_bp ?? 10000)) * 100) / 100 },
  });
});

routes.post("/api/market/orders", async (c) => {
  return withIdempotency(c, "market.order", async () => {
    const { user } = await requireUser(c);
    const country = await ownedCountry(c.env.DB, user.id);
    if (!country) return { status: 409, data: { error: "no_country" } };
    const body = await c.req.json().catch(() => null);
    const parsed = orderSchema.safeParse(body);
    if (!parsed.success) return { status: 400, data: { error: "invalid_input" } };
    const { resource, side, price, quantity } = parsed.data;
    if (await isPaused(c.env.DB, "market")) return { status: 423, data: { error: "world_paused" } };
    try {
      const result = await placeOrder(c.env.DB, country.id, resource as ResourceKey, side, price, quantity, c.req.header("idempotency-key")!);
      return { status: 201, data: result };
    } catch (e) {
      if (e instanceof HTTPException) return { status: e.status, data: { error: e.message } };
      return { status: 500, data: { error: "market_error" } };
    }
  });
});

routes.post("/api/market/orders/:id/cancel", async (c) => {
  const { user } = await requireUser(c);
  const s = await loadSession(c);
  assertCsrf(c, s!.session.csrf);
  const country = await ownedCountry(c.env.DB, user.id);
  if (!country) return fail(c, "no_country", 409);
  await cancelOrder(c.env.DB, country.id, Number(c.req.param("id")));
  return ok(c, { cancelled: true });
});

/* ------------------------------------------------------------ world/news */

routes.get("/api/news", async (c) => {
  const rows = await all<{ id: number; category: string; template_key: string; payload_json: string; created_at: string; country: string | null }>(
    c.env.DB,
    `SELECT e.id, e.category, e.template_key, e.payload_json, e.created_at, c.name_fa AS country
       FROM game_events e LEFT JOIN countries c ON c.id = e.actor_country_id
      WHERE e.visibility = 'public' ORDER BY e.id DESC LIMIT 40`,
  );
  return ok(c, {
    news: rows.map((r) => ({ id: r.id, category: r.category, template: r.template_key, payload: JSON.parse(r.payload_json), country: r.country, at: r.created_at })),
  });
});

routes.get("/api/rankings", async (c) => {
  const rows = await all<{ id: number; name_fa: string; iso2: string; gdp: number; treasury: number; stability_bp: number }>(
    c.env.DB,
    `SELECT c.id, c.name_fa, c.iso2, c.gdp, s.treasury, s.stability_bp
       FROM countries c JOIN country_state s ON s.country_id = c.id
      WHERE c.status = 'owned' ORDER BY c.gdp DESC LIMIT 50`,
  );
  return ok(c, { rankings: rows });
});

/* ----------------------------------------------------------------- chat */

routes.get("/api/chat", async (c) => {
  const { user } = await requireUser(c);
  const country = await ownedCountry(c.env.DB, user.id);
  const channel = c.req.query("channel") ?? "global";
  try {
    const ch = await resolveChannel(c.env.DB, user, country ? { id: country.id, name_fa: country.name_fa, iso2: country.iso2 } : null, channel);
    const messages = await listMessages(c.env.DB, ch.conversationId);
    const alliance = country
      ? await one<{ name: string }>(c.env.DB, "SELECT a.name FROM alliance_members m JOIN alliances a ON a.id = m.alliance_id WHERE m.country_id = ?", country.id)
      : null;
    const dmTargets = await all<{ id: number; name_fa: string; iso2: string }>(
      c.env.DB,
      "SELECT id, name_fa, iso2 FROM countries WHERE status = 'owned' AND id != ? AND owner_id IS NOT NULL ORDER BY name_fa",
      country?.id ?? 0,
    );
    return ok(c, {
      channel: ch.kind,
      title: ch.title,
      messages,
      channels: {
        global: true,
        alliance: Boolean(alliance),
        allianceName: alliance?.name ?? null,
        dmTargets,
      },
    });
  } catch (e) {
    if (e instanceof HTTPException) return fail(c, e.message, e.status);
    return fail(c, "chat_failed", 500);
  }
});

routes.post("/api/chat", async (c) => {
  const { user } = await requireUser(c);
  const s = await loadSession(c);
  assertCsrf(c, s!.session.csrf);
  const left = await rateLimit(c.env.DB, `chat:${user.id}`, 1, 6);
  if (left <= 0) return fail(c, "slow_down", 429);
  const body = await c.req.json().catch(() => null);
  const channel = String(body?.channel ?? "global");
  const text = String(body?.body ?? "");
  const country = await ownedCountry(c.env.DB, user.id);
  try {
    const ch = await resolveChannel(c.env.DB, user, country ? { id: country.id, name_fa: country.name_fa, iso2: country.iso2 } : null, channel);
    const id = await postMessage(c.env.DB, ch.conversationId, user.id, text);
    return ok(c, { id }, 201);
  } catch (e) {
    if (e instanceof HTTPException) return fail(c, e.message, e.status);
    return fail(c, "chat_failed", 500);
  }
});

routes.post("/api/chat/:id/delete", async (c) => {
  const { user } = await requireUser(c);
  const s = await loadSession(c);
  assertCsrf(c, s!.session.csrf);
  try {
    await deleteMessage(c.env.DB, Number(c.req.param("id")), user.id, false);
    return ok(c, { deleted: true });
  } catch (e) {
    if (e instanceof HTTPException) return fail(c, e.message, e.status);
    return fail(c, "delete_failed", 500);
  }
});

routes.post("/api/chat/:id/report", async (c) => {
  const { user } = await requireUser(c);
  const s = await loadSession(c);
  assertCsrf(c, s!.session.csrf);
  const body = await c.req.json().catch(() => null);
  try {
    await reportMessage(c.env.DB, user.id, Number(c.req.param("id")), String(body?.reason ?? "abuse").slice(0, 300));
    return ok(c, { reported: true });
  } catch (e) {
    if (e instanceof HTTPException) return fail(c, e.message, e.status);
    return fail(c, "report_failed", 500);
  }
});

/* ------------------------------------------------------------- profiles */

routes.get("/api/profile/country/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const row = await one<CountryRow & { owner_handle: string | null; owner_since: string | null }>(
    c.env.DB,
    `SELECT c.*, u.handle AS owner_handle, u.created_at AS owner_since
       FROM countries c LEFT JOIN users u ON u.id = c.owner_id WHERE c.id = ?`,
    id,
  );
  if (!row) return fail(c, "not_found", 404);
  const state = await one<StateRow>(c.env.DB, "SELECT * FROM country_state WHERE country_id = ?", id);
  const regions = await getRegions(c.env.DB, id);
  const units = await loadUnits(c.env.DB, id);
  const army = summarize(units, row.gdp);
  const alliance = await one<{ name: string; tag: string }>(
    c.env.DB,
    "SELECT a.name, a.tag FROM alliance_members m JOIN alliances a ON a.id = m.alliance_id WHERE m.country_id = ?",
    id,
  );
  const treaties = await one<{ n: number }>(
    c.env.DB,
    "SELECT COUNT(*) AS n FROM treaties WHERE status = 'active' AND (a_country_id = ? OR b_country_id = ?)",
    id,
    id,
  );
  const rank = await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) + 1 AS n FROM countries WHERE status = 'owned' AND gdp > ?", row.gdp);
  const events = await all<{ template_key: string; payload_json: string; created_at: string }>(
    c.env.DB,
    "SELECT template_key, payload_json, created_at FROM game_events WHERE (actor_country_id = ? OR target_country_id = ?) AND visibility = 'public' ORDER BY id DESC LIMIT 8",
    id,
    id,
  );
  const band = army.totalUnits === 0 ? "بی‌ارتش" : army.totalUnits < 40 ? "کوچک" : army.totalUnits < 120 ? "متوسط" : army.totalUnits < 300 ? "قوی" : "بزرگ";
  return ok(c, {
    country: { id: row.id, nameFa: row.name_fa, nameEn: row.name_en, iso2: row.iso2, continent: row.continent, population: row.population, gdp: row.gdp, status: row.status },
    owner: row.owner_handle,
    state: state ? { stabilityBp: state.stability_bp, satisfactionBp: state.satisfaction_bp, warExhaustionBp: state.war_exhaustion_bp ?? 0 } : null,
    regions: regions.map((r) => ({ name: r.name_fa, kind: r.kind, controlBp: r.control_bp, occupied: Boolean(r.occupier_country_id) })),
    army: { band, readinessBp: army.readinessBp, units: army.totalUnits },
    alliance,
    treaties: treaties?.n ?? 0,
    rank: rank?.n ?? null,
    events: events.map((e) => ({ template: e.template_key, payload: JSON.parse(e.payload_json), at: e.created_at })),
    intelNote: "اعداد دقیق خزانه و ترکیب ارتش سایر کشورها عمومی نیست؛ فقط برآورد نمایش داده می‌شود.",
  });
});

routes.get("/api/profile/player/:handle", async (c) => {
  const user = await one<{ id: number; handle: string; display_name: string; reputation: number; created_at: string; status: string }>(
    c.env.DB,
    "SELECT id, handle, display_name, reputation, created_at, status FROM users WHERE handle = ?",
    c.req.param("handle"),
  );
  if (!user) return fail(c, "not_found", 404);
  const country = await one<CountryRow>(c.env.DB, "SELECT * FROM countries WHERE owner_id = ?", user.id);
  const rank = country
    ? await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) + 1 AS n FROM countries WHERE status = 'owned' AND gdp > ?", country.gdp)
    : null;
  const messages = await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM messages WHERE user_id = ? AND deleted_at IS NULL", user.id);
  return ok(c, {
    player: { handle: user.handle, displayName: user.display_name, reputation: user.reputation, joinedAt: user.created_at, status: user.status === "active" ? "active" : "restricted", messages: messages?.n ?? 0 },
    country: country ? { id: country.id, nameFa: country.name_fa, iso2: country.iso2, gdp: country.gdp } : null,
    rank: rank?.n ?? null,
  });
});

routes.post("/api/currency", async (c) => {
  const { user } = await requireUser(c);
  const s = await loadSession(c);
  assertCsrf(c, s!.session.csrf);
  const country = await ownedCountry(c.env.DB, user.id);
  if (!country) return fail(c, "no_country", 409);
  if (await isPaused(c.env.DB)) return fail(c, "world_paused", 423);
  const left = await rateLimit(c.env.DB, `fx:${country.id}`, 1, 43200);
  if (left <= 0) return fail(c, "currency_cooldown", 429);
  const body = await c.req.json().catch(() => null);
  const action = String(body?.action ?? "");
  const st = await one<{ treasury: number; fx_bp: number; satisfaction_bp: number }>(
    c.env.DB,
    "SELECT treasury, fx_bp, satisfaction_bp FROM country_state WHERE country_id = ?",
    country.id,
  );
  if (!st) return fail(c, "state_missing", 500);
  const nowIso = now();
  if (action === "devalue") {
    const amount = Math.round(country.gdp * 0.012);
    const fx = Math.max(4000, st.fx_bp - 1200);
    const inflation = Math.max(0, Math.min(10000, Math.round(((10000 - fx) / Math.max(1, fx)) * 10000)));
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE country_state SET treasury = treasury + ?, fx_bp = ?, inflation_bp = ?, satisfaction_bp = MAX(0, satisfaction_bp - 350) WHERE country_id = ?").bind(amount, fx, inflation, country.id),
      c.env.DB.prepare("INSERT INTO financial_ledger (country_id, account, direction, amount, reason, created_at) VALUES (?, 'currency', 'credit', ?, 'currency.devalue', ?)").bind(country.id, amount, nowIso),
      c.env.DB.prepare("INSERT INTO game_events (category, severity, actor_country_id, template_key, payload_json, created_at) VALUES ('economy', 1, ?, 'currency.devalue', ?, ?)").bind(country.id, JSON.stringify({ country: country.name_fa, fx }), nowIso),
    ]);
    return ok(c, { fxBp: fx, treasury: st.treasury + amount });
  }
  if (action === "support") {
    const cost = Math.round(country.gdp * 0.015);
    if (st.treasury < cost) return fail(c, "insufficient_funds", 400);
    const fx = Math.min(14000, st.fx_bp + 800);
    const inflation = Math.max(0, Math.min(10000, Math.round(((10000 - fx) / Math.max(1, fx)) * 10000)));
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE country_state SET treasury = treasury - ?, fx_bp = ?, inflation_bp = ?, satisfaction_bp = MIN(10000, satisfaction_bp + 120) WHERE country_id = ? AND treasury >= ?").bind(cost, fx, inflation, country.id, cost),
      c.env.DB.prepare("INSERT INTO financial_ledger (country_id, account, direction, amount, reason, created_at) VALUES (?, 'currency', 'debit', ?, 'currency.support', ?)").bind(country.id, cost, nowIso),
    ]);
    return ok(c, { fxBp: fx, treasury: st.treasury - cost });
  }
  return fail(c, "invalid_action", 400);
});

routes.post("/api/tutorial/done", async (c) => {
  const { user } = await requireUser(c);
  const s = await loadSession(c);
  assertCsrf(c, s!.session.csrf);
  await run(c.env.DB, "UPDATE users SET tutorial_done = 1 WHERE id = ?", user.id);
  return ok(c, { done: true });
});

routes.post("/api/dev/force-tick", async (c) => {
  if (c.env.ENVIRONMENT !== "development") return fail(c, "not_found", 404);
  await run(c.env.DB, "UPDATE operations SET next_tick_at = ? WHERE status = 'active'", iso(Date.now() - 1000));
  const n = await tickDueOperations(c.env.DB, 50);
  return ok(c, { ticks: n });
});

routes.get("/api/world-map", async (c) => {
  const countries = await all<any>(
    c.env.DB,
    `SELECT c.id, c.code, c.iso2, c.name_fa, c.status, u.handle AS owner,
            (SELECT COUNT(*) FROM country_regions r WHERE r.country_id = c.id AND r.occupier_country_id IS NOT NULL) AS occupied,
            (SELECT COUNT(*) FROM country_regions r WHERE r.country_id = c.id AND r.kind = 'capital' AND r.occupier_country_id IS NOT NULL) AS capital_occupied
       FROM countries c LEFT JOIN users u ON u.id = c.owner_id`,
  );
  const wars = await all<any>(
    c.env.DB,
    `SELECT w.id, w.started_at, a.code AS a_code, a.name_fa AS a_name, b.code AS b_code, b.name_fa AS b_name
       FROM wars w JOIN countries a ON a.id = w.attacker_country_id JOIN countries b ON b.id = w.defender_country_id
      WHERE w.status = 'active'`,
  );
  const atWar = new Set<string>();
  for (const w of wars) { atWar.add(w.a_code); atWar.add(w.b_code); }
  return ok(c, {
    countries: countries.map((x) => ({
      id: x.id, code: x.code, iso2: x.iso2, nameFa: x.name_fa, owner: x.owner,
      occupied: x.occupied, capitalOccupied: x.capital_occupied > 0,
      atWar: atWar.has(x.code), owned: Boolean(x.owner),
    })),
    wars,
    stats: {
      owned: countries.filter((x) => x.owner).length,
      atWar: atWar.size,
      occupiedRegions: countries.reduce((n, x) => n + Number(x.occupied), 0),
      wars: wars.length,
    },
  });
});

routes.get("/api/health", (c) => ok(c, { status: "ok", at: now() }));
routes.get("/api/ready", async (c) => {
  const r = await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM countries");
  return ok(c, { status: r ? "ready" : "empty", countries: r?.n ?? 0 });
});


/* ------------------------------------------------------------- military */

routes.get("/api/military", async (c) => {
  const { country } = await requireCountry(c);
  await tickDueOperations(c.env.DB, 10);
  const units = await loadUnits(c.env.DB, country.id);
  const summary = summarize(units, country.gdp);
  const profile = JSON.parse(country.profile_json);
  const regions = await getRegions(c.env.DB, country.id);
  const ops = await all<any>(
    c.env.DB,
    `SELECT o.id, o.public_id, o.stance, o.status, o.control_bp, o.control_start_bp, o.ticks, o.next_tick_at,
            o.attacker_country_id, o.defender_country_id, o.attacker_power, o.defender_power,
            a.name_fa AS attacker_name, d.name_fa AS defender_name, r.name_fa AS region_name, r.kind AS region_kind
       FROM operations o JOIN countries a ON a.id = o.attacker_country_id JOIN countries d ON d.id = o.defender_country_id
       JOIN country_regions r ON r.id = o.region_id
      WHERE o.status = 'active' AND (o.attacker_country_id = ? OR o.defender_country_id = ?)
      ORDER BY o.id DESC`,
    country.id,
    country.id,
  );
  const targets = await all<any>(
    c.env.DB,
    `SELECT c.id AS country_id, c.name_fa AS country_name, c.iso2,
            r.id AS region_id, r.name_fa AS region_name, r.kind, r.control_bp, r.occupier_country_id
       FROM countries c JOIN country_regions r ON r.country_id = c.id
      WHERE c.status = 'owned' AND c.id != ? AND r.occupier_country_id IS NULL
      ORDER BY c.name_fa, r.id`,
    country.id,
  );
  const w = await all<{ id: number; a_name: string; b_name: string; attacker_country_id: number; defender_country_id: number }>(
    c.env.DB,
    `SELECT w.id, a.name_fa AS a_name, b.name_fa AS b_name, w.attacker_country_id, w.defender_country_id
       FROM wars w JOIN countries a ON a.id = w.attacker_country_id JOIN countries b ON b.id = w.defender_country_id
      WHERE w.status = 'active' AND (w.attacker_country_id = ? OR w.defender_country_id = ?)`,
    country.id,
    country.id,
  );
  const fx = (await one<{ fx_bp: number }>(c.env.DB, "SELECT fx_bp FROM country_state WHERE country_id = ?", country.id))?.fx_bp ?? 10000;
  return ok(c, {
    country: { id: country.id, nameFa: country.name_fa, iso2: country.iso2, gdp: country.gdp },
    launchCost: { money: Math.round(country.gdp * 0.002 * importPremium(fx)), oil: Math.round(profile.oilCap * 0.5 * 1000) },
    summary,
    units: summary.units,
    catalogue: UNITS.map((u) => ({
      ...u,
      cost: unitCost(u, profile, country.gdp, 1, fx),
    })),
    regions,
    operations: ops,
    targets,
    wars: w,
  });
});

routes.post("/api/military/recruit", async (c) => {
  return withIdempotency(c, "military.recruit", async () => {
    const { user } = await requireUser(c);
    const country = await ownedCountry(c.env.DB, user.id);
    if (!country) return { status: 409, data: { error: "no_country" } };
    const body = await c.req.json().catch(() => null);
    if (await isPaused(c.env.DB, "military")) return { status: 423, data: { error: "world_paused" } };
    const type = String(body?.type ?? "") as UnitKey;
    const batches = Number(body?.batches ?? 1);
    const profile = JSON.parse(country.profile_json);
    try {
      const res = await recruit(c.env.DB, country, profile, type, batches, (await one<{ fx_bp: number }>(c.env.DB, "SELECT fx_bp FROM country_state WHERE country_id = ?", country.id))?.fx_bp ?? 10000);
      return { status: 201, data: res };
    } catch (e) {
      if (e instanceof HTTPException) return { status: e.status, data: { error: e.message } };
      return { status: 500, data: { error: "recruit_failed" } };
    }
  });
});

routes.post("/api/operations", async (c) => {
  return withIdempotency(c, "operation.launch", async () => {
    const { user } = await requireUser(c);
    const attacker = await ownedCountry(c.env.DB, user.id);
    if (!attacker) return { status: 409, data: { error: "no_country" } };
    if (await isPaused(c.env.DB, "military")) return { status: 423, data: { error: "world_paused" } };
    const body = await c.req.json().catch(() => null);
    const regionId = Number(body?.regionId);
    const stance = String(body?.stance ?? "attrition");
    const commitments = body?.commitments && typeof body.commitments === "object" ? body.commitments : {};
    const region = await one<{ id: number; country_id: number }>(c.env.DB, "SELECT id, country_id FROM country_regions WHERE id = ?", regionId);
    if (!region) return { status: 404, data: { error: "region_not_found" } };
    const defender = await one<CountryRow>(c.env.DB, "SELECT * FROM countries WHERE id = ?", region.country_id);
    if (!defender || defender.status !== "owned") return { status: 409, data: { error: "target_not_owned" } };
    try {
      const res = await launchOperation(c.env.DB, attacker, defender, { regionId, stance: stance as any, commitments }, c.req.header("idempotency-key")!);
      return { status: 201, data: res };
    } catch (e) {
      if (e instanceof HTTPException) return { status: e.status, data: { error: e.message } };
      return { status: 500, data: { error: "operation_failed" } };
    }
  });
});

routes.post("/api/operations/:id/decision", async (c) => {
  const { user } = await requireUser(c);
  const s = await loadSession(c);
  assertCsrf(c, s!.session.csrf);
  const country = await ownedCountry(c.env.DB, user.id);
  if (!country) return fail(c, "no_country", 409);
  const body = await c.req.json().catch(() => null);
  try {
    await setDecision(c.env.DB, country.id, Number(c.req.param("id")), String(body?.decision ?? ""));
    return ok(c, { ok: true });
  } catch (e) {
    if (e instanceof HTTPException) return fail(c, e.message, e.status);
    return fail(c, "decision_failed", 500);
  }
});

routes.get("/api/operations/:id", async (c) => {
  const { country } = await requireCountry(c);
  const op = await one<any>(c.env.DB, "SELECT * FROM operations WHERE id = ?", Number(c.req.param("id")));
  if (!op) return fail(c, "not_found", 404);
  if (op.attacker_country_id !== country.id && op.defender_country_id !== country.id) return fail(c, "forbidden", 403);
  const logs = await all<any>(c.env.DB, "SELECT * FROM battle_logs WHERE operation_id = ? ORDER BY tick", op.id);
  return ok(c, { operation: op, logs });
});

/* ------------------------------------------------------------ diplomacy */

routes.get("/api/diplomacy", async (c) => {
  const { country } = await requireCountry(c);
  const base = await listDiplomacy(c.env.DB, country.id);
  const targets = await all<any>(
    c.env.DB,
    `SELECT id, name_fa, iso2 FROM countries WHERE status = 'owned' AND id != ? ORDER BY name_fa`,
    country.id,
  );
  return ok(c, { ...base, targets, offersFa: { nap: "پیمان عدم تعرض", ceasefire: "آتش‌بس", peace: "پیمان صلح" } });
});

routes.post("/api/diplomacy/offers", async (c) => {
  return withIdempotency(c, "diplomacy.offer", async () => {
    const { user } = await requireUser(c);
    const from = await ownedCountry(c.env.DB, user.id);
    if (!from) return { status: 409, data: { error: "no_country" } };
    const body = await c.req.json().catch(() => null);
    if (await isPaused(c.env.DB, "diplomacy")) return { status: 423, data: { error: "world_paused" } };
    const toId = Number(body?.toCountryId);
    const type = String(body?.type ?? "");
    const to = await one<CountryRow>(c.env.DB, "SELECT * FROM countries WHERE id = ? AND status = 'owned'", toId);
    if (!to) return { status: 404, data: { error: "target_not_found" } };
    try {
      const id = await createOffer(c.env.DB, from, to, type, {}, c.req.header("idempotency-key")!);
      return { status: 201, data: { offerId: id } };
    } catch (e) {
      if (e instanceof HTTPException) return { status: e.status, data: { error: e.message } };
      return { status: 500, data: { error: "offer_failed" } };
    }
  });
});

routes.post("/api/diplomacy/offers/:id/respond", async (c) => {
  const { user } = await requireUser(c);
  const s = await loadSession(c);
  assertCsrf(c, s!.session.csrf);
  const country = await ownedCountry(c.env.DB, user.id);
  if (!country) return fail(c, "no_country", 409);
  const body = await c.req.json().catch(() => null);
  try {
    const res = await respondOffer(c.env.DB, country.id, Number(c.req.param("id")), Boolean(body?.accept));
    return ok(c, res);
  } catch (e) {
    if (e instanceof HTTPException) return fail(c, e.message, e.status);
    return fail(c, "respond_failed", 500);
  }
});

routes.get("/api/alliances", async (c) => {
  const { country } = await requireCountry(c);
  return ok(c, await listAlliances(c.env.DB, country.id));
});

routes.post("/api/alliances", async (c) => {
  const { user } = await requireUser(c);
  const s = await loadSession(c);
  assertCsrf(c, s!.session.csrf);
  const country = await ownedCountry(c.env.DB, user.id);
  if (!country) return fail(c, "no_country", 409);
  const body = await c.req.json().catch(() => null);
  if (await isPaused(c.env.DB, "diplomacy")) return fail(c, "world_paused", 423);
  try {
    if (body?.action === "join") {
      await joinAlliance(c.env.DB, country, Number(body.allianceId));
    } else if (body?.action === "leave") {
      await leaveAlliance(c.env.DB, country);
    } else {
      await createAlliance(c.env.DB, country, String(body?.name ?? ""), String(body?.tag ?? ""));
    }
    return ok(c, { ok: true });
  } catch (e) {
    if (e instanceof HTTPException) return fail(c, e.message, e.status);
    return fail(c, "alliance_failed", 500);
  }
});

/* --------------------------------------------------------- notifications */

routes.get("/api/notifications", async (c) => {
  const { user } = await requireUser(c);
  const rows = await all<any>(
    c.env.DB,
    "SELECT id, kind, severity, title_fa, body_fa, link, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 40",
    user.id,
  );
  return ok(c, { notifications: rows, unread: await unreadCount(c.env.DB, user.id) });
});

routes.post("/api/notifications/read", async (c) => {
  const { user } = await requireUser(c);
  const s = await loadSession(c);
  assertCsrf(c, s!.session.csrf);
  const body = await c.req.json().catch(() => null);
  if (body?.id) {
    await run(c.env.DB, "UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?", now(), Number(body.id), user.id);
  } else {
    await run(c.env.DB, "UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL", now(), user.id);
  }
  return ok(c, { unread: await unreadCount(c.env.DB, user.id) });
});

routes.get("/api/settlements", async (c) => {
  const { country } = await requireCountry(c);
  const rows = await all<any>(c.env.DB, "SELECT day, revenue, costs, net FROM budget_settlements WHERE country_id = ? ORDER BY day DESC LIMIT 14", country.id);
  return ok(c, { settlements: rows });
});
