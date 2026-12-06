// Build a static, lazy-loaded world map (SVG paths keyed by ISO3) from Natural Earth 110m.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { geoNaturalEarth1, geoPath } from "d3-geo";
import { feature } from "topojson-client";

const ROOT = path.resolve(import.meta.dirname, "..");
const topo = JSON.parse(await readFile(path.join(ROOT, "node_modules/world-atlas/countries-110m.json"), "utf8"));
const mledoze = JSON.parse(await readFile(path.join(ROOT, ".cache/mledoze.json"), "utf8"));

const numericToIso3 = new Map();
for (const c of mledoze) {
  if (c.ccn3) numericToIso3.set(String(Number(c.ccn3)).padStart(3, "0"), c.cca3);
}

const fc = feature(topo, topo.objects.countries);
const features = fc.features.filter((f) => f.id !== "010" && f.properties?.name !== "Antarctica");

const W = 800, H = 400;
const projection = geoNaturalEarth1().fitExtent([[6, 6], [W - 6, H - 6]], { type: "FeatureCollection", features });
const pathGen = geoPath(projection);

const countries = {};
let unmapped = 0;
for (const f of features) {
  const numeric = String(f.id).padStart(3, "0");
  const iso3 = numericToIso3.get(numeric);
  if (!iso3) { unmapped++; continue; }
  countries[iso3] = { d: pathGen(f) ?? "", n: f.properties?.name ?? iso3 };
}

const out = { width: W, height: H, countries };
const dir = path.join(ROOT, "apps/web/public");
await mkdir(dir, { recursive: true });
await writeFile(path.join(dir, "world-map.json"), JSON.stringify(out));
const kb = (JSON.stringify(out).length / 1024).toFixed(0);
console.log(`map countries: ${Object.keys(countries).length}, unmapped: ${unmapped}, size: ${kb} KB`);
