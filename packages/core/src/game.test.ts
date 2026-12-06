import { describe, expect, it } from "vitest";
import {
  ECON,
  ZERO_MODS,
  battlePower,
  buildingCost,
  controlFactor,
  dailyFlows,
  seededRandom,
  unitCost,
  UNITS,
  BUILDINGS,
  type CountryProfile,
} from "./game.js";

const profile: CountryProfile = {
  oilCap: 100_000,
  energyCap: 1_000_000,
  foodCap: 200_000,
  steelCap: 50_000,
  aluCap: 5_000,
  rareCap: 100,
};

const base = {
  gdp: 500_000_000_000,
  population: 50_000_000,
  profile,
  taxBp: 1800,
  satisfactionBp: 6000,
  buildingLevels: 0,
  mods: { ...ZERO_MODS },
};

describe("economy", () => {
  it("is energy-positive with balanced demand", () => {
    const f = dailyFlows(base);
    expect(f.energyNet).toBeGreaterThan(0);
    expect(f.industryFactor).toBe(1);
  });

  it("reduces industrial output when energy is short", () => {
    const f = dailyFlows({ ...base, profile: { ...profile, steelCap: 5_000_000 } });
    expect(f.energyNet).toBeLessThan(0);
    expect(f.industryFactor).toBeLessThan(1);
    expect(f.steelProd).toBeLessThan(5_000_000);
  });

  it("uses satisfaction for compliance and keeps revenue positive", () => {
    const f = dailyFlows(base);
    expect(f.compliance).toBeGreaterThan(0.7);
    expect(f.revenue).toBeGreaterThan(0);
    expect(f.net).toBeCloseTo(f.revenue - f.costs, 5);
  });

  it("charges military upkeep in the daily cost", () => {
    const withArmy = dailyFlows({ ...base, militaryUpkeep: 5_000_000 });
    const without = dailyFlows(base);
    expect(withArmy.costs - without.costs).toBeCloseTo(5_000_000, 3);
  });

  it("scales production by controlled territory", () => {
    const full = dailyFlows(base);
    const half = dailyFlows({ ...base, controlFactor: 0.5 });
    expect(half.energyProd).toBeCloseTo(full.energyProd * 0.5, 3);
    expect(half.steelProd).toBeLessThan(full.steelProd);
    expect(half.steelProd).toBeGreaterThan(0);
  });
});

describe("territory", () => {
  it("computes control share and ignores enemy-occupied regions", () => {
    const regions = [
      { control_bp: 10000, occupier_country_id: null },
      { control_bp: 10000, occupier_country_id: null },
      { control_bp: 10000, occupier_country_id: null },
      { control_bp: 10000, occupier_country_id: 9 },
      { control_bp: 10000, occupier_country_id: 9 },
    ];
    expect(controlFactor(regions, 1)).toBeCloseTo(0.6, 5);
    expect(controlFactor([], 1)).toBe(1);
  });
});

describe("battle math", () => {
  it("is deterministic per seed/tick and stays in [0,1)", () => {
    const a = seededRandom("op-seed", 3, 1);
    const b = seededRandom("op-seed", 3, 1);
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(1);
    expect(seededRandom("other", 3, 1)).not.toBe(a);
  });

  it("rewards readiness superlinearly", () => {
    const unit = (r: number) => [{ attack: 10, defense: 12, quantity: 100, readiness_bp: r }];
    const high = battlePower(unit(9000), "attack", 1, 1);
    const low = battlePower(unit(3000), "attack", 1, 1);
    expect(high).toBeGreaterThan(low * 3);
  });

  it("prices unit batches and buildings with level scaling", () => {
    const c = unitCost(UNITS[0]!, profile, base.gdp, 2);
    expect(c.troops).toBe(20);
    expect(c.money).toBeGreaterThan(0);
    const b0 = buildingCost(BUILDINGS[0]!, profile, base.gdp, 0);
    const b2 = buildingCost(BUILDINGS[0]!, profile, base.gdp, 2);
    expect(b2.money).toBeGreaterThan(b0.money);
    expect(b2.hours).toBeGreaterThan(b0.hours);
  });
});

describe("constants", () => {
  it("keeps catch-up bounded", () => {
    expect(ECON.maxCatchupHours).toBeLessThanOrEqual(72);
  });

  it("prices industrial materials once, not two near-identical resources", () => {
    const c = unitCost(UNITS[1]!, profile, 500_000_000_000, 1);
    expect(c.materials).toBeGreaterThan(0);
    expect(c.steel).toBeGreaterThan(0);
  });
});
