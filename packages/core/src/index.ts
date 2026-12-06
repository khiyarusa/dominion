export * from "./game.js";
export * from "./auth.js";
export * from "./format.js";
export * from "./schemas.js";
export { default as countryData } from "./data/countries.json";

import data from "./data/countries.json";
import type { CountryRow } from "./game.js";
export const COUNTRIES = (data as unknown as { countries: CountryRow[] }).countries;
export const DATA_META = (data as unknown as { meta: Record<string, unknown> }).meta;
export const COUNTRY_BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));
