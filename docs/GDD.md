> **Implementation note (2026-12-07):** active FX, debt interest and the 14/48/12 catalogue are not shipped. The live build uses one credit, economic output growth, 5 resources (materials merged), 6 buildings, 6 technologies and 5 unit roles. See `ECONOMY_MODEL.md` and `RELEASE_2026-12-07-ECONOMY.md`. The text below is the target design, not all of it is implemented.

# GAME DESIGN DOCUMENT — WORLD WAR III: DOMINION

Version 1.0 (discovery). All numbers are **defaults in the configuration registry**, not constants
in code. Every coefficient named here has a `config_key` and is editable in DOMINION CONTROL.

---

## 1. Fantasy and promise

You are the national command authority of a real country in a fictional, escalating global crisis.
You do not command battalions by hand; you decide what your state becomes, what it can sustain, who
it trusts, and where it will spend its last reserves.

The promise to the player:

- **The world is real and shared.** One world. Your neighbour is a person, not a script.
- **Time matters.** Factories finish while you sleep. So do invasions.
- **Every number is a consequence.** Energy shortages stop steel. Steel shortages stop tanks.
  Tank losses stop offensives. Offensives change borders. Borders change revenue.
- **Short sessions are viable.** 3 minutes to read the digest and issue two orders; 30 minutes to
  plan a war.

The promise to the operator: a game whose economy, wars and politics can be tuned, audited and
explained, without redeploying code.

### Non-negotiable invariants (from the brief)

1. One persistent world, no resets, no parallel public worlds.
2. Human-owned countries only; 195 entries; one owner per country; one country per user.
3. Unowned countries are **completely dormant** — no production, upkeep, army, diplomacy, trade,
   market participation or events. They are selection slots.
4. Offline players keep only **previously authorised** continuations (construction, research,
   contracts, deployments, policies). The engine never invents a new decision for them.
5. Server-authoritative, real-time, no turns.

---

## 2. Design pillars

| Pillar | What it means in practice | What we refuse |
| --- | --- | --- |
| **Interlock** | Every subsystem has at least two inbound and two outbound couplings. | Stats that only decorate a screen. |
| **Legible depth** | The player can explain a loss in one sentence ("I ran out of power"). | Hidden modifiers and fake precision. |
| **Asymmetric starts, symmetric rules** | Countries differ in starting endowments, never in available mechanics. | "Great power" auto-win; pay-to-win. |
| **Deterrence over blitz** | War is expensive, slow to start, and hard to finish. | One-tap conquest; overnight annexation. |
| **Return-friendly** | Digest-first UI, alerts with severity, no punish-by-absence beyond authorised continuations. | Notification spam; offline decay of *unrelated* systems. |
| **Operator-tunable** | ~180 config keys with validation, versions, rollback and impact preview. | Balance hard-coded across 10 packages. |

---

## 3. Core loop

**Minute loop (mobile, 2–4 min)**
1. Open Command Centre → read "Since You Left" digest (max 5 items, ranked by severity).
2. Resolve one blocking issue (energy deficit, food shortage, treasury < 0, operation decision).
3. Issue one order (construction, research, recruitment, market order, diplomatic offer).
4. Optional: check one market price, one neighbour, one alliance message.
5. Leave. Optionally enable "notify me when the operation reaches Phase 3".

**Hour loop**
- Adjust production priorities, rebalance the grid, fill a resource gap on the market, respond to
  diplomacy, rotate readiness, reinforce a front.

**Week loop**
- Complete a building tier, unlock a tech that changes a constraint, sign or break a treaty, win or
  lose a limited war, reshape a region, climb a ranking.

**Season loop (no reset)**
- The world accumulates history: alliances harden, sanctions bite, borders move, the news archive
  becomes the game's memory. There is no wipe; prestige and history are permanent.

---

## 4. Time model

| Clock | Value | Notes |
| --- | --- | --- |
| `world.time_scale` | **1.0** (range 0.25–4.0) | 1× real time at launch. Justification: one global world, humans in every timezone; acceleration advantages raiders and punishes sleep. |
| Economy sweep | every 60 s | Claims ≤ 200 due `scheduled_actions`; accrues production/upkeep for "hot" countries. |
| Lazy accrual | on read/write | `last_settled_at` → compute elapsed, cap catch-up at 72 h per materialisation, then persist. |
| Fiscal settlement | daily 00:00 UTC | One immutable `budget_settlements` row per owned country per day. |
| Construction / research | real elapsed time | Completion is a `scheduled_action`, not a countdown in the client. |
| Battle tick | every 5 min per active operation | Scheduled action; phases change only at gate times. |
| Market | event-driven | Matching on order placement; no periodic auction. |
| Treaty expiry | scheduled action at `expires_at` | |

Graceful degradation: if the sweep misses ticks (deploy, incident), the next run catches up from
persisted timestamps. Catch-up is bounded and idempotent; it never creates a "double day".

---

## 5. Country selection

### 5.1 Data model per country card

Identity (`code`, `iso2`, `name_fa`, `name_en`, `flag_key`), geography (`continent`, `subregion`,
`lat/lon`, `neighbours[]`), reference statistics (population, GDP, GDP per capita, energy production
and consumption, oil/gas reserves, arable land, steel output, aluminium output, rare-mineral
endowment, road/rail density, port count, airport count), and **derived game profile** (resource
tier 1–5 per resource, industry tier, infrastructure tier, workforce tier, stability baseline).

Reference data and balance data are separate tables (`country_reference_stats` vs
`country_starting_profile`) so that a World Bank revision never silently rebalances the game.

### 5.2 Fairness rule

Real statistics set **relative endowments**, compressed by a square-root/log curve into tiers so a
top economy starts perhaps 2.2× a mid economy, never 200×. Every country must have at least one
credible path to relevance (energy, food, minerals, transit, workforce, or geography).

### 5.3 Claim flow

1. Search/filter (continent, resource, "only unclaimed", population band).
2. Detail sheet: flag, profile radar (5 axes), neighbours, "why this is hard" note, ownership.
3. Confirm sheet restating the two irreversible facts (one country per account; claim is public).
4. Server transaction: `UPDATE countries SET owner_id=?, claimed_at=? WHERE id=? AND owner_id IS NULL`
   → affected rows must be 1 → insert `country_ownership` + `ownership_history` → seed starting
   state from profile → emit `game_events(country_claimed)` → audit.
5. On failure, return a specific reason (`already_claimed`, `already_owns_country`, `suspended`).

No client-side "reserve". No hold timer. First committed transaction wins.

---

## 6. Resources and the economy

### 6.1 Currencies and units

| Concept | Storage | Display |
| --- | --- | --- |
| Treasury / all money | `BIGINT` **centi-IRU** (×100) | auto-scaled: K / M / B / T IRU |
| Resources (oil, energy, food, steel, aluminium, rare minerals) | `BIGINT` **milli-units** (×1000) | 1 decimal |
| Workforce | `BIGINT` persons | thousands |
| Industrial capacity | `INT` capacity points | points |
| Ratios | `INT` basis points (0–10000) | % |

**National currency**: every country has `currency_code`, `fx_index` (bp of parity) and `inflation_bp`.
`fx_index` is driven by debt ratio, stability, trade balance and monetary policy. It multiplies
domestic tax yield and import cost, so currency policy is a real lever without a second ledger.

### 6.2 Resource semantics

| Resource | Produced by | Consumed by | Shortage effect |
| --- | --- | --- | --- |
| **Energy** (MWh) | power plants, imports | every industry, cities, military | industrial efficiency × `(supply/demand)^0.8`; blackout events below 0.7 |
| **Oil** (bbl) | oil fields, imports | refineries, armour, air, naval | fuel rationing: readiness decay, operation speed −30% |
| **Food** (t) | farms, imports | population, army | satisfaction −, stability −, output −, unrest events |
| **Steel** (t) | steel mills | construction, vehicles, ships | construction queue stalls, unit production stalls |
| **Aluminium** (t) | smelters | aircraft, light vehicles, electronics | air/naval production stalls |
| **Rare minerals** (t) | mines, imports | electronics, precision weapons, research | tech-heavy units and advanced research slowed |
| **Workforce** (people) | population, migration policy | all facilities | efficiency × `(available/required)^0.7`; unemployment reduces satisfaction |
| **Capacity** (points) | buildings, tech | — (constraint) | caps total industrial throughput |

Workforce and capacity are **not tradeable**; the six material resources and money are.

### 6.3 Daily production (per owned country)

```
gross_energy      = Σ power_plants.output × fuel_ok × tech_energy × stability_factor
energy_demand     = Σ industry.energy_req + cities.energy_req + military.energy_req
energy_factor     = clamp(energy_supply / max(1, energy_demand), 0, 1) ^ 0.8
workforce_factor  = clamp(available_workers / max(1, required_workers), 0, 1) ^ 0.7
stability_factor  = 0.70 + stability_bp/10000 × 0.30          # 0.70 … 1.00
industry_output   = capacity_points × 0.85 × energy_factor
                    × workforce_factor × stability_factor × tech_industry
food_output       = arable_capacity × 0.9 × workforce_factor × tech_agri
                    × weather_modifier(0.92…1.08, seeded per day)
oil_output        = wells × 1.0 × tech_extraction × depletion_factor
```

Every produced/consumed amount is written to `resource_ledger` with `reason`, `ref_type`, `ref_id`,
so a player can ask "where did my steel go?" and get an answer.

### 6.4 Treasury

```
daily_revenue = gdp × tax_rate_bp/10000 / 365 × compliance
              × (fx_index/10000)                       # national currency effect
              + building_income
              + trade_fees + reparations + aid_received
daily_cost    = military_upkeep + building_upkeep + civil_budget
              + infrastructure_upkeep + debt_interest
              + operation_cost + sanctions_cost
balance       = daily_revenue − daily_cost
```

- Negative treasury becomes `debt` at `debt_interest_bp` (default 35 bp/day on drawn debt).
- Debt > 90% of GDP: growth penalty and FX pressure. > 130%: borrowing blocked, stability decay.
- Tax above `tax.pressure_threshold_bp` (default 2600 = 26%) reduces satisfaction per point.
- All money mutations are double-entry: `financial_ledger(debit_account, credit_account, amount,
  currency, ref_type, ref_id)`. Sum per account must equal the account balance at all times.

### 6.5 Interlock examples (tested as domain rules)

- Energy deficit → industry efficiency → steel output → construction stalls → army expansion stalls.
- Food deficit → satisfaction → tax compliance → treasury → debt → FX → import cost → more deficit.
- Sanctions → trade fee + partner refusal → export revenue → budget → readiness.
- War → fuel + steel consumption → civilian construction slowdown → post-war reconstruction bill.
- Research "combined-cycle plants" → energy output +18% → unlocks aluminium smelting at scale.

---

## 7. Construction and infrastructure

14 families, 5 levels each (`level_cost_multiplier = 2.15`, `level_time_multiplier = 1.85`):

| # | Family | Primary effect | Inputs at build | Upkeep |
| --- | --- | --- | --- | --- |
| 1 | Steel mill | +steel capacity | steel, energy, workforce | energy, workforce, money |
| 2 | Aluminium smelter | +aluminium capacity | aluminium ore import, energy | **high energy**, money |
| 3 | Oil field | +oil output | steel, workforce | money, energy |
| 4 | Refinery | oil → fuel, +energy | steel, rare minerals | energy, money |
| 5 | Power plant (gas/coal) | +energy | steel, workforce | fuel, money |
| 6 | Renewables | +energy, no fuel | aluminium, rare minerals | money |
| 7 | Farm complex | +food | steel, workforce | energy, money |
| 8 | Rare-earth mine | +rare minerals | steel, workforce | energy, money |
| 9 | Research centre | +research speed | steel, rare minerals | energy, money |
| 10 | Port | +trade capacity, +import speed | steel, workforce | money |
| 11 | Airport | +logistics, +air projection | aluminium, steel | fuel, money |
| 12 | Rail/road hub | +internal logistics, +supply radius | steel, workforce | money |
| 13 | Logistics depot | +supply range, +stockpile cap | steel, workforce | money |
| 14 | Fortification | +regional defence | steel, workforce | money |

Rules:
- Cost and required resources are **reserved at order time** (ledger holds); refund 70% on cancel
  before 25% progress, 0% after.
- One active order per `(country, family, region)`. Duplicate submission is blocked by idempotency
  and a partial unique index.
- Completion is a scheduled action; on completion the level increments, capacity is recomputed, and
  a `construction_completed` event fires.
- Buildings need a region; destroyed infrastructure in occupied regions stops producing.

---

## 8. Research and technology

8 branches × 6 tiers = **48 technologies**. Each has prerequisites (usually same branch tier−1 plus
one cross-branch), cost (IRU + rare minerals + research points), duration, and **at least one
mechanical effect** — never a cosmetic "+2%".

| Branch | Tier 1 | Tier 3 | Tier 6 |
| --- | --- | --- | --- |
| Economy | Tax administration (+compliance) | Banking reform (+borrowing cap) | Sovereign fund (interest on surplus) |
| Industry | Lean production (+yield) | Automation (+capacity, −workforce) | Modular shipbuilding (+naval build speed) |
| Energy | Grid efficiency (−losses) | Combined cycle (+18% output) | Next-gen baseload (+35%, −fuel) |
| Agriculture | Crop rotation (+food) | Cold chain (−spoilage) | Precision agriculture (+yield, −workforce) |
| Logistics | Inventory control (+stockpile) | Rail signalling (+supply radius) | Predictive logistics (+operation speed) |
| Military | Modern small arms (+infantry) | Guided artillery (+firepower) | Integrated air defence (+interception) |
| Communications | Encrypted command (+order speed) | Satellite relay (+recon) | Network-centric warfare (+coordination) |
| Information | SIGINT (+intel accuracy) | Deception ops (+false intel risk) | Autonomous ISR (+detection) |

Rules: one active project per country; progress accrues from elapsed time × research centres ×
stability × funding level; abandoning refunds nothing but preserves 40% progress as "accumulated
knowledge" for that tech (config `research.abandon_retain_bp`).

---

## 9. Military

### 9.1 Structure

- **Personnel pool** (recruitable from population; costs money and reduces workforce).
- **Equipment** produced by industry (steel/aluminium/rare minerals) into branch stockpiles.
- **12 unit types** across 5 branches:
  - Ground: infantry, armour, artillery, mechanised.
  - Air: multirole, interceptor, ground-attack, transport.
  - Naval: frigate, submarine, carrier group (late tech).
  - Air defence: SAM battery, radar network (support).
  - Support: engineer, logistics, medical (multipliers, not damage).
- Each unit has `strength`, `readiness_bp`, `supply_days`, `experience_bp`, `upkeep_per_day`,
  `fuel_req`, `ammo_req`.

### 9.2 Readiness and supply

```
readiness' = clamp(readiness + (supply_ok ? +6bp : −10bp) + training_bonus − op_attrition, 0, 10000)
supply_ok  = supply_days ≥ 1 and fuel_stock ≥ fuel_req and ammo_stock ≥ ammo_req
```
Low readiness lowers combat power roughly quadratically (`readiness^1.6`), so a well-supplied
smaller force can beat a larger starving one. This is the core "logistics matters" lesson.

### 9.3 Military ↔ economy

Recruitment removes workforce; equipment consumes steel/aluminium/rare minerals; standing army
consumes money + fuel daily; operations consume ammo and add `war_exhaustion`; losses reduce
satisfaction; occupation raises unrest and garrison cost in the occupied regions.

---

## 10. Hybrid real-time warfare

### 10.1 Operation lifecycle

```
DRAFT → VALIDATED → STAGING (6h) → ADVANCE (ticked) → ENGAGEMENT (ticked, decision gates)
      → EXPLOITATION (optional) → RESOLUTION → (CEASEFIRE | OCCUPATION | WITHDRAWAL)
```

- **DRAFT/VALIDATED**: player picks operation type (`raid`, `offensive`, `siege`, `blockade`,
  `air campaign`, `defence`), target country + target regions, committed forces, posture.
- **STAGING** (config, 4–12 h): visible to the defender as "movement detected" with an intel
  confidence band, not exact numbers. Gives diplomacy a window. Cancellable at 50% cost.
- **ADVANCE**: forces move along adjacency; supply lines drawn from origin depots; interdiction
  possible.
- **ENGAGEMENT**: 5-minute ticks. At each **decision gate** (start, 25%, 50%, 75%) the attacker and
  defender may choose one of: `press`, `hold`, `rotate reserves`, `target logistics`, `request
  ceasefire`, `withdraw`. Choices are queued with a deadline; if no choice arrives, the persisted
  standing order applies (never a new AI decision — just the player's prior standing order).
- **RESOLUTION**: casualties, equipment loss, region control delta, exhaustion, news event, battle
  report (replayable from `battle_events`).

### 10.2 Combat model (deterministic, seeded)

Per tick and per engaged region:

```
P_attack = Σ units( strength × readiness^1.6 × experience × tech_mult
                    × terrain_mult × posture_mult × supply_mult )
P_defend = Σ units( ... ) × fortification_mult × home_defence_mult
ratio    = P_attack / max(1, P_defend)
control_delta = clamp( (ratio − 1) × k_region × terrain_slow, −8, +8 )   # percentage points/tick
casualties    = base_casualty × intensity × (0.5 + ratio_inverse) × randomness(seeded)
```

- `k_region` default 2.2; `terrain_slow` 0.5 (mountain) … 1.2 (plains).
- Randomness: `PRNG(operation_id, tick, region_id)` → uniform ±12%. No `Math.random()`, so any
  battle can be replayed exactly from persisted inputs.
- The UI shows a **band** ("advantage: modest / strong / overwhelming") and the top three factors,
  never a fake "87.4% win chance".
- No side may lose more than `battle.max_tick_loss_bp` (default 900 = 9%) of committed strength in
  one tick; this prevents one-tick wipes and keeps gates meaningful.

### 10.3 Territory

- A country has 6–14 `regions` (capital, core, industrial, coastal, border, resource).
- `regional_control(region_id, controller_country_id, occupier_country_id, control_bp, contested_bp,
  since)`.
- Occupation requires `control_bp ≥ 6000`; contested regions cannot produce for either side above
  50% efficiency.
- **Capitulation**: capital occupied **and** ≥ 55% of regions controlled (config) → the defender's
  player is removed from command, country becomes `admin_hold` (not unowned-simulated), a peace
  conference window opens, and the victor may claim terms. The defeated player enters a 24 h
  re-entry cooldown and may claim another unowned country.
- Unclaimed countries can **never** be attacked, occupied, taxed, or used as a free resource source.

### 10.4 Anti-cheat and integrity

- All orders validated server-side against persisted strength, supply, adjacency, treaties, and
  cooldowns.
- Operations lock the committed force rows (`SELECT … FOR UPDATE`) so the same division cannot be in
  two battles.
- `operation_id` + `idempotency_key` unique; duplicate submissions are no-ops.
- Post-restart reconciliation re-derives the current phase from `next_tick_at`; missed ticks are
  replayed deterministically (bounded to 24 ticks) and logged.

---

## 11. Diplomacy

Treaty types (all require explicit acceptance by every party; silence is never consent):

| Type | Effect | Duration | Break penalty |
| --- | --- | --- | --- |
| Non-aggression | blocks offensive ops | 24–168 h | reputation −, 24 h casus belli |
| Ceasefire | stops active ops, freezes control | 12–72 h | immediate war resumption, penalty |
| Peace | ends war, transfers/returns regions | permanent until violated | severe reputation |
| Trade agreement | reduced market fee, priority matching | 48–336 h | fee restored |
| Defence pact | auto-joins defensive war (with 6 h opt-out) | 72–336 h | reputation −, alliance strain |
| Alliance | shared channel, projects, optional treasury | open-ended | membership loss |
| Sanctions | blocks trade + fee, visibility of exposure | 24–168 h | reputation − |
| Recognition | diplomatic status, enables treaties | permanent | — |

Rules:
- Offers have `sender`, `receiver`, `terms_json` (validated schema per type), `expires_at`,
  `status ∈ {pending, accepted, rejected, expired, withdrawn, violated}`.
- Accepting is a single transaction: re-validate both parties, write treaty, emit event, notify.
- Violations are recorded (`treaty_violations`) with evidence refs; they change `reputation` and
  alliance trust.

---

## 12. Alliances

- Create (name, tag, emblem, doctrine, optional open/closed), apply, approve, roles
  (`leader`, `officer`, `member`, `observer`), permissions matrix.
- Shared projects (e.g., joint radar, joint logistics hub) funded by explicit contributions.
- Optional shared treasury: every withdrawal requires `alliance_treasury_grants` approved by the
  configured quorum; leaders **cannot** unilaterally withdraw member national funds.
- Alliance chat and announcements live in their own channel; history is retained.
- Leaving/dissolving keeps a permanent membership history and reputation effects.

---

## 13. Market and trade

- **Order book per resource** with `side`, `price_centi_iru_per_unit`, `quantity`, `filled`,
  `expires_at`, `min_fill`.
- Matching: price-time priority; partial fills allowed; self-trade prevented; fee in bp
  (`market.fee_bp` default 60, reduced by trade agreements).
- Escrow: buyer funds and seller goods are reserved at order creation, released on fill, refunded
  on cancel/expiry.
- **Direct contracts**: negotiated price, duration (delivery over N days), penalty clause; each
  delivery is its own ledger row.
- No bot liquidity, ever. Empty market = real scarcity; the UI must say so honestly.
- Analytics: last price, 24 h volume, spread, depth (top 5 levels), 7-day sparkline (from
  `market_candles` aggregated hourly).

---

## 14. Player-driven world events and news

Every news item is a rendering of a persisted `game_events` row:

- `category`, `severity`, `actor_country_id`, `target_country_id`, `region_id`, `payload_json`,
  `template_key`, `created_at`, `visibility`.
- Text is generated by versioned Persian/English templates with **only validated payload values**
  (no free-form LLM text in production; an optional admin-authored template is allowed).
- Admin can also publish **scheduled world events** (environmental, diplomatic summit) from the
  Event Builder — predefined mechanics, never simulated countries.

---

## 15. Social systems

- Profiles (player: handle, joined, reputation, achievements; country: flag, government, stats).
- Global news feed, filtered by "my continent / my alliance / world".
- Notifications with severity (`critical`, `action`, `info`) and per-category mute.
- Messaging: DMs (rate-limited, reportable), alliance channel, global chat (moderated, cooldowns,
  shadow-mute for spam).
- Rankings: GDP, treasury, industrial output, military power, research, reputation, regional
  control, alliance power. Historical snapshots daily.
- Moderation: report → queue → action (`warn`, `mute`, `suspend`, `ban`) with audit and appeal note.

---

## 16. Onboarding (first 20 minutes)

1. Cinematic 3-panel intro (skippable, < 8 s, no video download).
2. Country selection with a "recommended for new players" filter (mid-tier, safe neighbourhood).
3. Guided first orders: build one power plant, set tax, place one sell order, open diplomacy tab.
4. "Your first 24 hours" checklist with real rewards (small treasury grant, no combat advantage).
5. First war is opt-in and requires reading a 5-line rules card; attacking a player < 48 h old is
   blocked (`protection.new_player_hours = 48`).

---

## 17. Balance targets

| Metric | Target | Measured by |
| --- | --- | --- |
| Time to first meaningful decision | < 90 s after claim | funnel telemetry |
| Session length (median) | 3–7 min | client events |
| D1 / D7 retention (soft launch) | 35% / 12% | cohort table |
| Economy runaway | top country < 3.5× median GDP after 30 days | nightly snapshot |
| War decisiveness | 60–80% of offensive ops change ≥1 region | operation stats |
| War cost | a medium war costs 8–15% of annual budget | settlement diff |
| Market liquidity | ≥ 30% of resources traded weekly once 100+ players | market stats |
| Dead-end states | < 2% of countries in "cannot act" for > 24 h | audit job |

Tuning process: change config → `config_versions` row → impact preview (recompute a sample of 20
countries offline) → staged rollout with `effective_at` → monitor → rollback if a guardrail trips.

---

## 18. What we deliberately exclude (v1)

- No tactical unit micro, no real-time twitch combat, no 3D battlefield.
- No AI/NPC countries, no bot market makers, no "neutral" simulated factions.
- No pay-to-win, no loot boxes, no ads in the command centre.
- No country switching without defeat/admin action.
- No multiple worlds, no seasonal resets, no offline single-player mode.
- No full-screen map as the primary navigation; the map is a drill-down.

---

## 19. Reference data sources (to be verified and licensed in Stage 1)

| Dataset | Use | Licence note |
| --- | --- | --- |
| ISO 3166-1 | codes, names | public standard; attribution |
| REST Countries | names, flags, region, population | open (check current licence) |
| World Bank WDI | GDP, population, energy, arable land | CC BY 4.0 |
| Natural Earth | coastlines, country polygons | public domain |
| geoBoundaries ADM1 | regions/provinces | CC BY 4.0, attribution required |
| EIA / IEA summaries | oil, energy context | cite; do not redistribute raw tables |
| Flag assets | UI | prefer SVG from an open flag set; verify each licence |

Every dataset gets a row in `docs/DATA_SOURCES.md` with URL, retrieval date, licence, and the exact
fields imported. Statistics are normalised to tiers before entering gameplay.
