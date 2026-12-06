// Builds packages/core/src/data/countries.json from open reference data.
// Sources: mledoze/countries (ODbL), World Bank WDI (CC BY 4.0), flagcdn (public-domain flag artwork).
// Run: node scripts/build-countries.mjs
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const CACHE = path.join(ROOT, ".cache");
const OUT = path.join(ROOT, "packages/core/src/data/countries.json");
const FLAGS = path.join(ROOT, "apps/web/public/flags");

async function fetchJson(url) {
  const r = await fetch(url, { headers: { "user-agent": "dominion-seed-builder/1.0" } });
  if (!r.ok) throw new Error(`${url} -> ${r.status}`);
  return r.json();
}

async function load(name, url) {
  await mkdir(CACHE, { recursive: true });
  const local = path.join(CACHE, name);
  if (existsSync(local)) return JSON.parse(await readFile(local, "utf8"));
  const data = await fetchJson(url);
  await writeFile(local, JSON.stringify(data));
  return data;
}

function wbMap(payload) {
  const m = new Map();
  if (!Array.isArray(payload) || !Array.isArray(payload[1])) return m;
  for (const row of payload[1]) {
    if (row.value == null || !row.countryiso3code) continue;
    const year = Number(row.date) || 0;
    const prev = m.get(row.countryiso3code);
    if (!prev || year > prev.year) m.set(row.countryiso3code, { year, value: Number(row.value) });
  }
  const out = new Map();
  for (const [k, v] of m) out.set(k, v.value);
  return out;
}

const MLEDOZE = "https://raw.githubusercontent.com/mledoze/countries/master/countries.json";
const IND = {
  gdp: "NY.GDP.MKTP.CD",
  pop: "SP.POP.TOTL",
  oilRents: "NY.GDP.PETR.RT.ZS",
  mineralRents: "NY.GDP.MINR.RT.ZS",
  agriLand: "AG.LND.AGRI.ZS",
  manufacturing: "NV.IND.MANF.ZS",
  elecPc: "EG.USE.ELEC.KH.PC",
};

const [mledoze, gdpRaw, popRaw, oilRaw, minRaw, agriRaw, manRaw, elecRaw] = await Promise.all([
  load("mledoze.json", MLEDOZE),
  load(`${IND.gdp}.json`, `https://api.worldbank.org/v2/country/all/indicator/${IND.gdp}?format=json&per_page=20000`),
  load(`${IND.pop}.json`, `https://api.worldbank.org/v2/country/all/indicator/${IND.pop}?format=json&per_page=20000`),
  load(`${IND.oilRents}.json`, `https://api.worldbank.org/v2/country/all/indicator/${IND.oilRents}?format=json&per_page=20000`),
  load(`${IND.mineralRents}.json`, `https://api.worldbank.org/v2/country/all/indicator/${IND.mineralRents}?format=json&per_page=20000`),
  load(`${IND.agriLand}.json`, `https://api.worldbank.org/v2/country/all/indicator/${IND.agriLand}?format=json&per_page=20000`),
  load(`${IND.manufacturing}.json`, `https://api.worldbank.org/v2/country/all/indicator/${IND.manufacturing}?format=json&per_page=20000`),
  load(`${IND.elecPc}.json`, `https://api.worldbank.org/v2/country/all/indicator/${IND.elecPc}?format=json&per_page=20000`),
]);

const GDP = wbMap(gdpRaw), POP = wbMap(popRaw), OIL = wbMap(oilRaw), MIN = wbMap(minRaw),
  AGRI = wbMap(agriRaw), MAN = wbMap(manRaw), ELEC = wbMap(elecRaw);

const KEEP_EXTRA = new Set(["VAT", "PSE", "TWN"]);
const CONTINENT = { Asia: "AS", Europe: "EU", Africa: "AF", Oceania: "OC", Antarctic: "AN", Americas: "AM" };
const NUM = (v, d) => (Number.isFinite(v) ? v : d);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const rows = mledoze
  .filter((c) => c.unMember || KEEP_EXTRA.has(c.cca3))
  .map((c) => {
    const iso3 = c.cca3, iso2 = c.cca2;
    const fa = c.translations?.per?.common ?? c.translations?.fas?.common ?? c.name.common;
    const pop = POP.get(iso3) ?? 500_000;
    const gdp = GDP.get(iso3) ?? pop * 12_000;
    const oilR = clamp(NUM(OIL.get(iso3), 0), 0, 60) / 100;
    const minR = clamp(NUM(MIN.get(iso3), 0), 0, 40) / 100;
    const agri = clamp(NUM(AGRI.get(iso3), 30), 0, 90) / 100;
    const man = clamp(NUM(MAN.get(iso3), 12), 0, 45) / 100;
    const elec = clamp(NUM(ELEC.get(iso3), 2500), 100, 25_000);
    const area = NUM(c.area, 100_000);

    // Game capacities (per day). Heuristic, documented as derived — not real production claims.
    const oilCap = oilR * pop * 0.17;
    const energyCap = (pop / 1000) * (elec / 1000) * 2.5;
    const foodCap = agri * area * 0.22;
    const steelCap = man * (gdp / 1e9) * 60;
    const aluCap = steelCap * (elec > 3000 ? 0.01 : 0.003);
    const rareCap = minR * (gdp / 1e9) * 3;

    let continent = CONTINENT[c.region] ?? "AS";
    if (continent === "AM") continent = /South America|Latin America/i.test(c.subregion) ? "SA" : "NA";

    return {
      code: iso3,
      iso2,
      nameFa: fa,
      nameEn: c.name.common,
      continent,
      subregion: c.subregion ?? "",
      capital: c.capital?.[0] ?? "",
      population: Math.round(pop),
      areaKm2: Math.round(area),
      gdp: Math.round(gdp),
      currency: Object.keys(c.currencies ?? {})[0] ?? "USD",
      borders: c.borders ?? [],
      latlng: c.latlng ?? [0, 0],
      estimated: { population: !POP.has(iso3), gdp: !GDP.has(iso3) },
      profile: {
        oilCap: Math.round(oilCap),
        energyCap: Math.round(energyCap),
        foodCap: Math.round(foodCap),
        steelCap: Math.round(steelCap),
        aluCap: Math.round(aluCap),
        rareCap: Math.round(rareCap),
      },
    };
  })
  .sort((a, b) => a.nameFa.localeCompare(b.nameFa, "fa"));

await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(
  OUT,
  JSON.stringify(
    {
      meta: {
        generatedAt: new Date().toISOString(),
        sources: [
          { name: "mledoze/countries", url: "https://github.com/mledoze/countries", licence: "ODbL-1.0" },
          { name: "World Bank WDI", url: "https://data.worldbank.org", licence: "CC BY 4.0" },
          { name: "flagcdn", url: "https://flagcdn.com", licence: "public-domain flag artwork" },
        ],
        count: rows.length,
        note: "Capacities are game heuristics derived from indicators; they are not statements of real output.",
      },
      countries: rows,
    },
    null,
    0,
  ),
);
console.log(`wrote ${rows.length} countries`);

// Flags (w160 PNG, ~1KB each)
await mkdir(FLAGS, { recursive: true });
let ok = 0;
for (let i = 0; i < rows.length; i += 12) {
  await Promise.all(
    rows.slice(i, i + 12).map(async (c) => {
      const dest = path.join(FLAGS, `${c.iso2.toLowerCase()}.png`);
      if (existsSync(dest)) { ok++; return; }
      const r = await fetch(`https://flagcdn.com/w160/${c.iso2.toLowerCase()}.png`);
      if (r.ok) {
        await writeFile(dest, Buffer.from(await r.arrayBuffer()));
        ok++;
      }
    }),
  );
}
console.log(`flags: ${ok}/${rows.length}`);
