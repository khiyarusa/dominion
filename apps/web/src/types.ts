export interface Me {
  user: { id: string; handle: string; displayName: string; reputation: number; createdAt: string } | null;
  csrf?: string;
  unread?: number;
  tutorialDone?: boolean;
  country?: { id: number; code: string; iso2: string; nameFa: string } | null;
}

export interface CountryCard {
  id: number;
  code: string;
  iso2: string;
  nameFa: string;
  nameEn: string;
  continent: string;
  population: number;
  gdp: number;
  profile: { oilCap: number; energyCap: number; foodCap: number; steelCap: number; aluCap: number; rareCap: number };
  owner: string | null;
  status: string;
}

export interface Flows {
  energyProd: number; energyDemand: number; energyNet: number;
  foodProd: number; foodDemand: number; foodNet: number;
  oilProd: number; oilDemand: number; oilNet: number;
  steelProd: number; aluProd: number; rareProd: number;
  industryFactor: number; revenue: number; costs: number; net: number; compliance: number;
}

export interface ResourceLine {
  key: string; fa: string; unit: string; amount: number; netPerDay: number; daysCover: number | null;
}

export interface DashboardData {
  country: { id: number; code: string; iso2: string; nameFa: string; nameEn: string; continent: string; population: number; gdp: number };
  state: { treasury: number; debt: number; stabilityBp: number; satisfactionBp: number; taxBp: number; lastSettledAt: string };
  flows: Flows;
  resources: ResourceLine[];
  orders: { id: number; key: string; target_level: number; complete_at: string; cost_money: number }[];
  research: { tech: string; startedAt: string; completeAt: string } | null;
  alerts: { severity: "critical" | "warning" | "info"; fa: string; hint: string }[];
  news: { id: number; category: string; template: string; payload: Record<string, unknown>; at: string }[];
  world: { owned: number; total: number; rank: number | null };
  techs: string[];
  buildings: { key: string; level: number }[];
  onboarding?: { built: boolean; army: boolean; traded: boolean; researched: boolean };
  currency?: { code: string; fxBp: number; inflationBp: number; localPerCredit: number };
}

export interface BookData {
  resource: string;
  book: {
    buys: OrderRow[]; sells: OrderRow[]; lastPrice: number | null; volume24h: number;
  };
  mine: { id: number; side: string; price: number; quantity: number; filled: number; status: string }[];
  balances: { resource: string; amount: number }[];
  feeBp: number;
  treasury: number;
  currency: { code: string; fxBp: number; localPerCredit: number };
}
export interface OrderRow {
  id: number; country_id: number; side: "buy" | "sell"; price: number; quantity: number; filled: number; country_name?: string;
}
