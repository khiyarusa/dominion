// 60-country engine simulation: 365 days of economy (output growth/deficit) + 20 wars.
// Pure domain logic, no HTTP/DB. Run: pnpm exec tsx scripts/sim-60.ts
import { readFileSync } from "node:fs";
import {
  ZERO_MODS,
  battlePower,
  dailyFlows,
  seededRandom,
  type CountryProfile,
} from "../packages/core/src/game.js";

type C = { code: string; nameFa: string; gdp: number; population: number; profile: CountryProfile };
const all = JSON.parse(readFileSync(new URL("../packages/core/src/data/countries.json", import.meta.url), "utf8")).countries as C[];
const byGdp = [...all].sort((a, b) => b.gdp - a.gdp);
const picked = [...byGdp.slice(0, 40)];
for (let i = 40; i < all.length && picked.length < 60; i += 3) picked.push(all[i]!);

type State = {
  c: C; output: number; treasury: number; stability: number; satisfaction: number;
  exhaustion: number; tax: number; army: number; control: number; deficitDays: number; levels: number;
};

const states: State[] = picked.map((c, i) => ({
  c,
  output: c.gdp * 0.9,
  treasury: c.gdp * 0.018,
  stability: 5600 + ((i * 137) % 800),
  satisfaction: 5600 + ((i * 211) % 900),
  exhaustion: 0,
  tax: 1400 + ((i * 173) % 1400),
  army: 20 + ((i * 37) % 180),
  control: 1 - ((i % 5) * 0.06),
  deficitDays: 0,
  levels: i % 11,
}));

const anomalies: string[] = [];
const bankrupt: string[] = [];
const outputStart = states.reduce((n, s) => n + s.output, 0);

for (let day = 1; day <= 365; day++) {
  for (const s of states) {
    const upkeep = Math.round(s.output * 0.0000002 * s.army);
    const flows = dailyFlows({
      gdp: s.output,
      population: s.c.population,
      profile: s.c.profile,
      taxBp: s.tax,
      satisfactionBp: s.satisfaction,
      buildingLevels: s.levels,
      mods: { ...ZERO_MODS },
      militaryUpkeep: upkeep,
      controlFactor: s.control,
    });
    if (![flows.revenue, flows.costs, flows.net].every(Number.isFinite)) anomalies.push(`NaN ${s.c.code} day ${day}`);
    s.treasury += flows.net;
    if (s.treasury < 0) s.deficitDays++; else s.deficitDays = 0;
    if (s.deficitDays > 45 && !bankrupt.includes(s.c.code)) bankrupt.push(s.c.code);
    if (flows.foodNet < 0) s.satisfaction -= 25;
    if (flows.energyNet < 0) s.stability -= 20;
    if (s.treasury < 0) s.stability -= 25;
    if (flows.foodNet >= 0 && flows.energyNet >= 0 && s.treasury >= 0) { s.stability += 6; s.satisfaction += 6; }
    if (day % 74 === 0) s.exhaustion = Math.min(8000, s.exhaustion + 1200);
    const growth = 0.00004 + s.levels * 0.000012 + (s.stability - 6000) * 0.0000004 - s.exhaustion * 0.0000004;
    s.output = Math.max(s.c.gdp * 0.3, s.output * (1 + Math.max(-0.002, Math.min(0.012, growth))));
    s.stability = Math.max(0, Math.min(10000, s.stability));
    s.satisfaction = Math.max(0, Math.min(10000, s.satisfaction));
    s.exhaustion = Math.max(0, s.exhaustion - 120);
    if (!Number.isFinite(s.treasury) || !Number.isFinite(s.output)) anomalies.push(`state ${s.c.code}`);
  }
}

let decisive = 0, stalled = 0, tickSum = 0;
const powers: number[] = [];
for (let w = 0; w < 20; w++) {
  const a = states[(w * 3) % states.length]!;
  const b = states[(w * 7 + 5) % states.length]!;
  if (a === b) continue;
  let control = 10000;
  const seed = `war-${w}`;
  for (let tick = 1; tick <= 36; tick++) {
    const atk = battlePower([{ attack: 30, defense: 20, quantity: a.army, readiness_bp: 7000 }], "attack", 1.1, 0.85 + seededRandom(seed, tick, 1) * 0.3);
    const def = Math.round(battlePower([{ attack: 20, defense: 34, quantity: b.army, readiness_bp: 7000 }], "defense", 1.0, 0.85 + seededRandom(seed, tick, 2) * 0.3) * 0.45);
    powers.push(atk, def);
    const delta = Math.max(-450, Math.min(2000, Math.round((atk / Math.max(1, def) - 1) * 900)));
    control = Math.max(0, control - delta);
    if (control <= 0) { decisive++; tickSum += tick; break; }
  }
  if (control > 0) { stalled++; tickSum += 36; }
}

const outputEnd = states.reduce((n, s) => n + s.output, 0);
console.log(JSON.stringify({
  countries: states.length,
  days: 365,
  outputGrowthPct: +(((outputEnd / outputStart) - 1) * 100).toFixed(1),
  deficitCountries: bankrupt.length,
  treasuryAvgB: +(states.reduce((n, s) => n + s.treasury, 0) / states.length / 1e9).toFixed(1),
  treasuryMinB: +(Math.min(...states.map((s) => s.treasury)) / 1e9).toFixed(1),
  treasuryMaxB: +(Math.max(...states.map((s) => s.treasury)) / 1e9).toFixed(1),
  wars: 20,
  decisive,
  stalled,
  avgTicks: +(tickSum / 20).toFixed(1),
  anomalies: anomalies.slice(0, 8),
  anomalyCount: anomalies.length,
}, null, 2));
if (anomalies.length) process.exitCode = 1;
