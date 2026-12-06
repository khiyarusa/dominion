export type ResourceKey = "oil" | "energy" | "food" | "steel" | "aluminium" | "rare_minerals";
export type Continent = "AF" | "AS" | "EU" | "NA" | "SA" | "OC" | "AN";

export interface CountryProfile {
  oilCap: number;
  energyCap: number;
  foodCap: number;
  steelCap: number;
  aluCap: number;
  rareCap: number;
}

export interface CountryRow {
  code: string;
  iso2: string;
  nameFa: string;
  nameEn: string;
  continent: Continent;
  subregion: string;
  capital: string;
  population: number;
  areaKm2: number;
  gdp: number;
  currency: string;
  borders: string[];
  latlng: [number, number];
  estimated: { population: boolean; gdp: boolean };
  profile: CountryProfile;
}

export const RESOURCES: { key: ResourceKey; fa: string; en: string; unit: string; icon: string }[] = [
  { key: "oil", fa: "نفت", en: "Oil", unit: "بشکه", icon: "oil" },
  { key: "energy", fa: "انرژی", en: "Energy", unit: "مگاوات‌ساعت", icon: "bolt" },
  { key: "food", fa: "غذا", en: "Food", unit: "تن", icon: "wheat" },
  { key: "steel", fa: "فولاد", en: "Steel", unit: "تن", icon: "steel" },
  { key: "aluminium", fa: "آلومینیوم", en: "Aluminium", unit: "تن", icon: "alu" },
  { key: "rare_minerals", fa: "مواد کمیاب", en: "Rare minerals", unit: "تن", icon: "rare" },
];

export const CONTINENT_FA: Record<Continent, string> = {
  AF: "آفریقا",
  AS: "آسیا",
  EU: "اروپا",
  NA: "آمریکای شمالی",
  SA: "آمریکای جنوبی",
  OC: "اقیانوسیه",
  AN: "جنوبگان",
};

export type BuildingKey = "power_plant" | "steel_mill" | "farm" | "oil_field" | "refinery" | "research_center";

export interface BuildingDef {
  key: BuildingKey;
  fa: string;
  en: string;
  descFa: string;
  moneyPctOfGdp: number;
  steelDays: number;
  rareDays: number;
  hours: number;
  effectFa: string;
}

export const BUILDINGS: BuildingDef[] = [
  { key: "power_plant", fa: "نیروگاه", en: "Power plant", descFa: "ظرفیت تولید برق را افزایش می‌دهد.", moneyPctOfGdp: 0.004, steelDays: 3, rareDays: 0, hours: 6, effectFa: "‎+۱۲٪ انرژی به‌ازای هر سطح" },
  { key: "steel_mill", fa: "کارخانه فولاد", en: "Steel mill", descFa: "تولید فولاد را بالا می‌برد، اما انرژی بیشتری می‌خواهد.", moneyPctOfGdp: 0.005, steelDays: 2, rareDays: 0, hours: 8, effectFa: "‎+۱۴٪ فولاد، ‎+۴٪ مصرف انرژی" },
  { key: "farm", fa: "مجتمع کشاورزی", en: "Farm complex", descFa: "تولید غذا را افزایش می‌دهد.", moneyPctOfGdp: 0.003, steelDays: 1, rareDays: 0, hours: 5, effectFa: "‎+۱۴٪ غذا، ‎+۲٪ مصرف انرژی" },
  { key: "oil_field", fa: "میدان نفت", en: "Oil field", descFa: "استخراج نفت را افزایش می‌دهد.", moneyPctOfGdp: 0.004, steelDays: 2, rareDays: 0, hours: 7, effectFa: "‎+۱۴٪ نفت" },
  { key: "refinery", fa: "پالایشگاه", en: "Refinery", descFa: "بازده انرژی را بهتر می‌کند و مصرف نفت را بالا می‌برد.", moneyPctOfGdp: 0.006, steelDays: 3, rareDays: 0, hours: 10, effectFa: "‎+۶٪ انرژی، ‎+۱۰٪ مصرف نفت" },
  { key: "research_center", fa: "مرکز پژوهش", en: "Research centre", descFa: "سرعت پژوهش را افزایش می‌دهد.", moneyPctOfGdp: 0.004, steelDays: 1, rareDays: 5, hours: 9, effectFa: "‎+۱۵٪ سرعت پژوهش" },
];

export interface TechDef {
  key: string;
  fa: string;
  branchFa: string;
  descFa: string;
  moneyPctOfGdp: number;
  hours: number;
  effect: "energy" | "steel" | "food" | "oil" | "tax" | "all" | "energy_demand";
  magnitudePct: number;
}

export const TECHS: TechDef[] = [
  { key: "energy_grid", fa: "بازده شبکه برق", branchFa: "انرژی", descFa: "تلفات شبکه را کاهش می‌دهد.", moneyPctOfGdp: 0.003, hours: 8, effect: "energy", magnitudePct: 10 },
  { key: "energy_combined", fa: "نیروگاه سیکل ترکیبی", branchFa: "انرژی", descFa: "بازده سوخت نیروگاه‌ها را بالا می‌برد.", moneyPctOfGdp: 0.005, hours: 14, effect: "energy", magnitudePct: 18 },
  { key: "industry_lean", fa: "تولید ناب", branchFa: "صنعت", descFa: "ضایعات خط تولید فولاد را کم می‌کند.", moneyPctOfGdp: 0.003, hours: 8, effect: "steel", magnitudePct: 10 },
  { key: "industry_auto", fa: "اتوماسیون صنعتی", branchFa: "صنعت", descFa: "بهره‌وری صنعت را بالا می‌برد و مصرف انرژی را کم می‌کند.", moneyPctOfGdp: 0.006, hours: 16, effect: "steel", magnitudePct: 16 },
  { key: "agri_rotation", fa: "تناوب زراعی", branchFa: "کشاورزی", descFa: "بازده زمین‌های کشاورزی را افزایش می‌دهد.", moneyPctOfGdp: 0.0025, hours: 7, effect: "food", magnitudePct: 12 },
  { key: "extract_enhanced", fa: "استخراج بهبودیافته", branchFa: "استخراج", descFa: "بازیافت چاه‌های نفت را بالا می‌برد.", moneyPctOfGdp: 0.0035, hours: 10, effect: "oil", magnitudePct: 14 },
  { key: "tax_admin", fa: "سامانه مالیاتی", branchFa: "اقتصاد", descFa: "فرار مالیاتی را کم می‌کند.", moneyPctOfGdp: 0.003, hours: 9, effect: "tax", magnitudePct: 6 },
  { key: "logistics_core", fa: "هسته لجستیک", branchFa: "لجستیک", descFa: "هماهنگی تولید را در همه بخش‌ها بهتر می‌کند.", moneyPctOfGdp: 0.0065, hours: 18, effect: "all", magnitudePct: 5 },
];

export interface Modifiers {
  energy: number;
  steel: number;
  food: number;
  oil: number;
  tax: number;
  all: number;
  energy_demand: number;
  research: number;
}

export const ZERO_MODS: Modifiers = { energy: 1, steel: 1, food: 1, oil: 1, tax: 1, all: 1, energy_demand: 1, research: 1 };

export interface BuildingLevel {
  key: BuildingKey;
  level: number;
}

export interface DailyFlows {
  energyProd: number;
  energyDemand: number;
  energyNet: number;
  foodProd: number;
  foodDemand: number;
  foodNet: number;
  oilProd: number;
  oilDemand: number;
  oilNet: number;
  steelProd: number;
  aluProd: number;
  rareProd: number;
  industryFactor: number;
  revenue: number;
  costs: number;
  net: number;
  compliance: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function modifiersFrom(buildings: BuildingLevel[], techs: string[]): Modifiers {
  const m: Modifiers = { ...ZERO_MODS };
  for (const b of buildings) {
    const lv = b.level;
    if (b.key === "power_plant") m.energy += 0.12 * lv;
    if (b.key === "steel_mill") m.steel += 0.14 * lv;
    if (b.key === "farm") m.food += 0.14 * lv;
    if (b.key === "oil_field") m.oil += 0.14 * lv;
    if (b.key === "refinery") { m.energy += 0.06 * lv; m.energy_demand += 0.1 * lv; }
    if (b.key === "research_center") m.research += 0.15 * lv;
  }
  for (const t of TECHS) {
    if (!techs.includes(t.key)) continue;
    const v = t.magnitudePct / 100;
    if (t.effect === "energy") m.energy += v;
    else if (t.effect === "steel") m.steel += v;
    else if (t.effect === "food") m.food += v;
    else if (t.effect === "oil") m.oil += v;
    else if (t.effect === "tax") m.tax += v;
    else if (t.effect === "all") { m.energy += v; m.steel += v; m.food += v; m.oil += v; }
  }
  // automation reduces energy demand
  if (techs.includes("industry_auto")) m.energy_demand -= 0.05;
  return m;
}

export interface EconomyInput {
  gdp: number;
  population: number;
  profile: CountryProfile;
  taxBp: number;
  satisfactionBp: number;
  debt: number;
  buildingLevels: number;
  mods: Modifiers;
}

export const ECON = {
  foodPerPersonDay: 0.00065,
  energyBaseFactor: 0.95,
  oilDemandFactor: 0.62,
  civilPct: 0.03,
  infraPct: 0.018,
  buildingUpkeepPctPerLevel: 0.00002,
  debtDailyBp: 35,
  maxCatchupHours: 72,
};

export function dailyFlows(i: EconomyInput): DailyFlows {
  const { profile, mods } = i;
  const all = mods.all;
  const energyProd = profile.energyCap * mods.energy * all;
  const energyDemand =
    profile.energyCap * ECON.energyBaseFactor * mods.energy_demand +
    profile.steelCap * 0.02 +
    profile.aluCap * 0.004;
  const energyNet = energyProd - energyDemand;
  const industryFactor = energyNet >= 0 ? 1 : clamp(1 + (energyNet / Math.max(1, energyDemand)) * 0.9, 0.35, 1);

  const foodProd = profile.foodCap * mods.food * all;
  const foodDemand = i.population * ECON.foodPerPersonDay;
  const oilProd = profile.oilCap * mods.oil * all;
  const oilDemand = profile.oilCap * ECON.oilDemandFactor * mods.energy_demand;
  const steelProd = profile.steelCap * mods.steel * all * industryFactor;
  const aluProd = profile.aluCap * mods.steel * all * industryFactor;
  const rareProd = profile.rareCap * mods.steel * all * industryFactor;

  const compliance = clamp(0.78 + (i.satisfactionBp / 10000) * 0.22 + (mods.tax - 1), 0.55, 1.02);
  const revenue = (i.gdp * (i.taxBp / 10000) / 365) * compliance;
  const costs =
    (i.gdp * (ECON.civilPct + ECON.infraPct)) / 365 +
    i.debt * (ECON.debtDailyBp / 10000) +
    i.gdp * ECON.buildingUpkeepPctPerLevel * i.buildingLevels;

  return {
    energyProd, energyDemand, energyNet,
    foodProd, foodDemand, foodNet: foodProd - foodDemand,
    oilProd, oilDemand, oilNet: oilProd - oilDemand,
    steelProd, aluProd, rareProd,
    industryFactor, revenue, costs, net: revenue - costs, compliance,
  };
}

export function buildingCost(def: BuildingDef, profile: CountryProfile, gdp: number, level: number) {
  const mult = 1 + 0.9 * level;
  return {
    money: Math.round(def.moneyPctOfGdp * gdp * mult),
    steel: Math.round(def.steelDays * profile.steelCap * mult),
    rare: Math.round(def.rareDays * profile.rareCap * mult),
    hours: Math.round(def.hours * (1 + 0.8 * level)),
  };
}

export function techCost(def: TechDef, gdp: number) {
  return { money: Math.round(def.moneyPctOfGdp * gdp), hours: def.hours };
}

export const TAX_MIN_BP = 500;
export const TAX_MAX_BP = 4500;

export function clampTax(bp: number) {
  return Math.round(clamp(bp, TAX_MIN_BP, TAX_MAX_BP));
}
