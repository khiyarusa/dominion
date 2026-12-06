// 60-country engine simulation: 365 days of economy + 20 deterministic wars.
// Pure domain logic, no HTTP/DB. Run: pnpm exec tsx scripts/sim-60.ts
import { readFileSync } from "node:fs";
import {
  ZERO_MODS,
  battlePower,
  dailyFlows,
  importPremium,
  seededRandom,
  type CountryProfile,
} from "../packages/core/src/game.js";

type C = { code: string; nameFa: string; gdp: number; population: number; profile: CountryProfile };
const all = JSON.parse(readFileSync(new URL("../packages/core/src/data/countries.json", import.meta.url), "utf8")).countries as C[];
const byGdp = [...all].sort((a, b) => b.gdp - a.gdp);
const picked = [...byGdp.slice(0, 40)];
for (let i = 40; i < all.length && picked.length < 60; i += 3) picked.push(all[i]!);

type State = {
  c: C;
  treasury: number;
  debt: number;
  stability: number;
  satisfaction: number;
  fx: number;
  exhaustion: number;
  tax: number;
  army: number;
  control: number;
  negativeDays: number;
};

const states: State[] = picked.map((c, i) => ({
  c,
  treasury: c.gdp * 0.02,
  debt: 0,
  stability: 5600 + ((i * 137) % 800),
  satisfaction: 5600 + ((i * 211) % 900),
  fx: 9800 + ((i * 31) % 400),
  exhaustion: 0,
  tax: 1400 + ((i * 173) % 1400),
  army: 20 + ((i * 37) % 180),
  control: 1 - ((i % 5) * 0.06),
  negativeDays: 0,
}));

const anomalies: string[] = [];
const fxSeries: number[] = [];
const bankrupt: string[] = [];

for (let day = 1; day <= 365; day++) {
  for (const s of states) {
    const upkeep = Math.round(s.c.gdp * 0.0000002 * s.army * importPremium(s.fx));
    const flows = dailyFlows({
      gdp: s.c.gdp,
      population: s.c.population,
      profile: s.c.profile,
      taxBp: s.tax,
      satisfactionBp: s.satisfaction,
      debt: s.debt,
      buildingLevels: 2,
      mods: { ...ZERO_MODS },
      militaryUpkeep: upkeep,
      controlFactor: s.control,
      fxBp: s.fx,
    });
    if (![flows.revenue, flows.costs, flows.net].every(Number.isFinite)) anomalies.push(`NaN flows ${s.c.code} day ${day}`);
    s.treasury += flows.net;
    if (s.treasury < 0) { s.negativeDays++; s.debt += Math.abs(s.treasury) * 0.02; } else { s.negativeDays = 0; }
    if (s.negativeDays > 30 && !bankrupt.includes(s.c.code)) bankrupt.push(s.c.code);

    if (flows.foodNet < 0) s.satisfaction -= 25;
    if (flows.energyNet < 0) s.stability -= 20;
    if (s.treasury < 0) s.stability -= 25;
    if (s.fx < 7000) s.satisfaction -= 20;
    if (flows.foodNet >= 0 && flows.energyNet >= 0 && s.treasury >= 0) { s.stability += 6; s.satisfaction += 6; }
    if (day % 37 === 0 && day % 74 === 0) s.exhaustion = Math.min(8000, s.exhaustion + 1200);

    const target = Math.max(4000, Math.min(14000, 10000 + (s.stability - 6000) * 0.4 - s.exhaustion * 0.6 - (s.debt / s.c.gdp) * 2000 + (flows.net >= 0 ? 250 : -400)));
    s.fx = Math.round(s.fx + (target - s.fx) * 0.06);
    s.stability = Math.max(0, Math.min(10000, s.stability));
    s.satisfaction = Math.max(0, Math.min(10000, s.satisfaction));
    s.exhaustion = Math.max(0, s.exhaustion - 120);
    if (!Number.isFinite(s.treasury) || !Number.isFinite(s.fx) || s.fx < 4000 || s.fx > 14000) anomalies.push(`state ${s.c.code} t=${Math.round(s.treasury)} fx=${s.fx}`);
  }
  if (day % 30 === 0) for (const s of states) fxSeries.push(s.fx);
}

// 20 deterministic wars, 36 ticks
let decisive = 0, stalled = 0, tickSum = 0;
const powers: number[] = [];
for (let w = 0; w < 20; w++) {
  const a = states[(w * 3) % states.length]!;
  const b = states[(w * 7 + 5) % states.length]!;
  if (a === b) continue;
  let control = 10000;
  const seed = `war-${w}`;
  for (let tick = 1; tick <= 36; tick++) {
    const aPower = battlePower([{ attack: 30, defense: 20, quantity: a.army, readiness_bp: 7000 }], "attack", 1.1, 0.85 + seededRandom(seed, tick, 1) * 0.3);
    const bPower = Math.round(battlePower([{ attack: 20, defense: 34, quantity: b.army, readiness_bp: 7000 }], "defense", 1.0, 0.85 + seededRandom(seed, tick, 2) * 0.3) * 0.45);
    powers.push(aPower, bPower);
    const delta = Math.max(-450, Math.min(2000, Math.round((aPower / Math.max(1, bPower) - 1) * 900)));
    control = Math.max(0, control - delta);
    if (control <= 0) { decisive++; tickSum += tick; break; }
  }
  if (control > 0) { stalled++; tickSum += 36; }
}

const fxMin = Math.min(...states.map((s) => s.fx));
const fxMax = Math.max(...states.map((s) => s.fx));
const avgTreasury = states.reduce((n, s) => n + s.treasury, 0) / states.length;
const report = {
  countries: states.length,
  days: 365,
  fxMin,
  fxMax,
  fxAvg: Math.round(fxSeries.reduce((n, v) => n + v, 0) / fxSeries.length),
  bankruptCountries: bankrupt.length,
  bankruptSample: bankrupt.slice(0, 8),
  treasuryAvgB: +(avgTreasury / 1e9).toFixed(1),
  treasuryMinB: +(Math.min(...states.map((s) => s.treasury)) / 1e9).toFixed(1),
  treasuryMaxB: +(Math.max(...states.map((s) => s.treasury)) / 1e9).toFixed(1),
  wars: 20,
  decisive,
  stalled,
  avgTicks: +(tickSum / 20).toFixed(1),
  maxPower: Math.max(...powers),
  minPower: Math.min(...powers),
  warCostAtParityB: +(picked[0]!.gdp * 0.002 / 1e9).toFixed(1),
  warCostAtWeakFxB: +(picked[0]!.gdp * 0.002 * importPremium(6000) / 1e9).toFixed(1),
  anomalies: anomalies.slice(0, 10),
  anomalyCount: anomalies.length,
};
console.log(JSON.stringify(report, null, 2));
if (anomalies.length) process.exitCode = 1;
