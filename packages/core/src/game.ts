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
  militaryUpkeep?: number;
  controlFactor?: number;
  fxBp?: number;
}

export const ECON = {
  foodPerPersonDay: 0.00045,
  energyBaseFactor: 0.9,
  oilDemandFactor: 0.62,
  civilPct: 0.03,
  infraPct: 0.018,
  buildingUpkeepPctPerLevel: 0.00002,
  debtDailyBp: 35,
  maxCatchupHours: 72,
  fxTargetBase: 10000,
  fxMoveRate: 0.06,
  fxMin: 4000,
  fxMax: 14000,
};

export function dailyFlows(i: EconomyInput): DailyFlows {
  const { profile, mods } = i;
  const all = mods.all;
  const control = i.controlFactor ?? 1;
  const energyProd = profile.energyCap * mods.energy * all * control;
  const energyDemand =
    profile.energyCap * ECON.energyBaseFactor * mods.energy_demand +
    profile.steelCap * 0.02 +
    profile.aluCap * 0.004;
  const energyNet = energyProd - energyDemand;
  const industryFactor = energyNet >= 0 ? 1 : clamp(1 + (energyNet / Math.max(1, energyDemand)) * 0.9, 0.35, 1);

  const foodProd = profile.foodCap * mods.food * all * control;
  const foodDemand = i.population * ECON.foodPerPersonDay;
  const oilProd = profile.oilCap * mods.oil * all * control;
  const oilDemand = profile.oilCap * ECON.oilDemandFactor * mods.energy_demand;
  const steelProd = profile.steelCap * mods.steel * all * industryFactor * control;
  const aluProd = profile.aluCap * mods.steel * all * industryFactor * control;
  const rareProd = profile.rareCap * mods.steel * all * industryFactor * control;

  const compliance = clamp(0.78 + (i.satisfactionBp / 10000) * 0.22 + (mods.tax - 1), 0.55, 1.02);
  const fx = (i.fxBp ?? 10000) / 10000;
  const revenue = (i.gdp * (i.taxBp / 10000) / 365) * compliance * Math.max(0.25, fx);
  const costs =
    (i.gdp * (ECON.civilPct + ECON.infraPct)) / 365 +
    i.debt * (ECON.debtDailyBp / 10000) +
    i.gdp * ECON.buildingUpkeepPctPerLevel * i.buildingLevels +
    (i.militaryUpkeep ?? 0);

  return {
    energyProd, energyDemand, energyNet,
    foodProd, foodDemand, foodNet: foodProd - foodDemand,
    oilProd, oilDemand, oilNet: oilProd - oilDemand,
    steelProd, aluProd, rareProd,
    industryFactor, revenue, costs, net: revenue - costs, compliance,
  };
}

export function importPremium(fxBp: number): number {
  return 1 + Math.max(0, (10000 - fxBp) / 10000) * 0.8;
}

export function buildingCost(def: BuildingDef, profile: CountryProfile, gdp: number, level: number, fxBp = 10000) {
  const mult = 1 + 0.9 * level;
  return {
    money: Math.round(def.moneyPctOfGdp * gdp * mult * importPremium(fxBp)),
    steel: Math.round(def.steelDays * profile.steelCap * mult),
    rare: Math.round(def.rareDays * profile.rareCap * mult),
    hours: Math.round(def.hours * (1 + 0.8 * level)),
  };
}

export function techCost(def: TechDef, gdp: number, fxBp = 10000) {
  return { money: Math.round(def.moneyPctOfGdp * gdp * importPremium(fxBp)), hours: def.hours };
}

export const TAX_MIN_BP = 500;
export const TAX_MAX_BP = 4500;

export function clampTax(bp: number) {
  return Math.round(clamp(bp, TAX_MIN_BP, TAX_MAX_BP));
}


/* ------------------------------------------------------------ military */

export type UnitKey =
  | "infantry"
  | "armour"
  | "artillery"
  | "mech"
  | "multirole"
  | "interceptor"
  | "sam"
  | "frigate";

export interface UnitDef {
  key: UnitKey;
  fa: string;
  branchFa: string;
  descFa: string;
  attack: number;
  defense: number;
  moneyPctOfGdp: number;
  steelDays: number;
  aluDays: number;
  rareDays: number;
  oilPerUnitDay: number;
  upkeepPctOfGdp: number;
}

export const UNITS: UnitDef[] = [
  { key: "infantry", fa: "پیاده‌نظام", branchFa: "زمینی", descFa: "هسته پایدار ارتش؛ ارزان و انعطاف‌پذیر.", attack: 12, defense: 15, moneyPctOfGdp: 0.0005, steelDays: 0.15, aluDays: 0, rareDays: 0, oilPerUnitDay: 30, upkeepPctOfGdp: 0.00000018 },
  { key: "armour", fa: "زرهی", branchFa: "زمینی", descFa: "قدرت تهاجمی بالا، نیازمند سوخت و فولاد.", attack: 40, defense: 30, moneyPctOfGdp: 0.0012, steelDays: 0.45, aluDays: 0.05, rareDays: 0.02, oilPerUnitDay: 90, upkeepPctOfGdp: 0.00000042 },
  { key: "artillery", fa: "توپخانه", branchFa: "زمینی", descFa: "شکستن خطوط دفاعی و فرسایش مدافع.", attack: 32, defense: 18, moneyPctOfGdp: 0.0009, steelDays: 0.35, aluDays: 0.03, rareDays: 0.01, oilPerUnitDay: 60, upkeepPctOfGdp: 0.00000030 },
  { key: "mech", fa: "پیاده مکانیزه", branchFa: "زمینی", descFa: "تحرک بالا برای بهره‌برداری از شکاف.", attack: 27, defense: 25, moneyPctOfGdp: 0.0010, steelDays: 0.30, aluDays: 0.06, rareDays: 0.02, oilPerUnitDay: 70, upkeepPctOfGdp: 0.00000032 },
  { key: "multirole", fa: "جنگنده چندمنظوره", branchFa: "هوایی", descFa: "برتری هوایی و ضربه به پشتیبانی دشمن.", attack: 44, defense: 20, moneyPctOfGdp: 0.0016, steelDays: 0.10, aluDays: 0.38, rareDays: 0.10, oilPerUnitDay: 120, upkeepPctOfGdp: 0.00000055 },
  { key: "interceptor", fa: "رهگیر", branchFa: "هوایی", descFa: "دفاع از آسمان کشور و اسکورت.", attack: 28, defense: 34, moneyPctOfGdp: 0.0013, steelDays: 0.08, aluDays: 0.30, rareDays: 0.08, oilPerUnitDay: 100, upkeepPctOfGdp: 0.00000045 },
  { key: "sam", fa: "سامانه پدافند", branchFa: "پدافند", descFa: "دفاع منطقه‌ای؛ مهاجم را گران می‌کند.", attack: 10, defense: 48, moneyPctOfGdp: 0.0010, steelDays: 0.06, aluDays: 0.20, rareDays: 0.12, oilPerUnitDay: 20, upkeepPctOfGdp: 0.00000028 },
  { key: "frigate", fa: "ناوچه", branchFa: "دریایی", descFa: "کنترل کرانه و اسکورت مسیرهای تجاری.", attack: 38, defense: 36, moneyPctOfGdp: 0.0018, steelDays: 0.30, aluDays: 0.30, rareDays: 0.08, oilPerUnitDay: 110, upkeepPctOfGdp: 0.00000060 },
];

export const UNIT_BATCH = 10;

export function unitCost(def: UnitDef, profile: CountryProfile, gdp: number, batches = 1, fxBp = 10000) {
  const b = batches * UNIT_BATCH;
  return {
    money: Math.round(def.moneyPctOfGdp * gdp * batches * importPremium(fxBp)),
    steel: Math.round(def.steelDays * profile.steelCap * batches),
    alu: Math.round(def.aluDays * profile.aluCap * batches),
    rare: Math.round(def.rareDays * profile.rareCap * batches),
    troops: b,
  };
}

export function unitUpkeep(def: UnitDef, gdp: number, quantity: number) {
  return Math.round(def.upkeepPctOfGdp * gdp * quantity);
}

/* ------------------------------------------------------------- warfare */

export const REGION_KINDS: Record<string, { fa: string; defense: number; resource: ResourceKey | null; share: number }> = {
  capital: { fa: "پایتخت", defense: 1.45, resource: null, share: 0 },
  industrial: { fa: "هسته صنعتی", defense: 1.15, resource: "steel", share: 0.3 },
  agri: { fa: "دشت کشاورزی", defense: 1.0, resource: "food", share: 0.3 },
  coastal: { fa: "کرانه", defense: 1.1, resource: "oil", share: 0.2 },
  border: { fa: "مرز", defense: 1.25, resource: null, share: 0 },
};

export const STANCES: Record<string, { fa: string; attack: number; loss: number; desc: string }> = {
  blitz: { fa: "تهاجم سریع", attack: 1.2, loss: 1.25, desc: "کنترل سریع‌تر، تلفات بیشتر" },
  attrition: { fa: "فرسایش", attack: 1.0, loss: 0.9, desc: "تعادل قدرت و تلفات" },
  siege: { fa: "محاصره", attack: 0.85, loss: 0.6, desc: "کندتر، اما پایدار و کم‌هزینه" },
};

export function controlFactor(regions: { control_bp: number; occupier_country_id: number | null }[], countryId: number) {
  if (regions.length === 0) return 1;
  let sum = 0;
  for (const r of regions) {
    if (r.occupier_country_id && r.occupier_country_id !== countryId) continue;
    sum += r.control_bp;
  }
  return Math.max(0.2, sum / (regions.length * 10000));
}

export function battlePower(
  units: { attack: number; defense: number; quantity: number; readiness_bp: number }[],
  mode: "attack" | "defense",
  multiplier: number,
  randomFactor: number,
) {
  let total = 0;
  for (const u of units) {
    const base = mode === "attack" ? u.attack : u.defense;
    total += u.quantity * base * (u.readiness_bp / 10000) ** 1.5;
  }
  return Math.round(total * multiplier * randomFactor);
}

/** Deterministic PRNG: same operation seed always replays the same battle. */
export function seededRandom(seed: string, tick: number, salt: number): number {
  let h = 2166136261 ^ tick ^ (salt * 374761393);
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
