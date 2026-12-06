// Local end-to-end smoke test against wrangler dev (http://127.0.0.1:8787).
const BASE = process.env.BASE ?? "http://127.0.0.1:8787";
let cookie = "";
let csrf = "";

async function call(path, { method = "GET", body, idem } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (method !== "GET") {
    headers["content-type"] = "application/json";
    if (csrf) headers["x-csrf"] = csrf;
    headers["idempotency-key"] = idem ?? crypto.randomUUID();
  }
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get("set-cookie");
  if (sc) cookie = sc.split(";")[0];
  const json = await res.json().catch(() => ({}));
  if (!json.ok) throw new Error(`${path} -> ${res.status} ${json.error ?? "unknown"}`);
  return json.data;
}

async function key(password, salt, iterations) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bytes = new Uint8Array(salt.match(/../g).map((h) => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: bytes, iterations }, base, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const handle = "smoke_" + Math.random().toString(36).slice(2, 7);
const password = "dominion-smoke-pass";

const ready = await call("/api/ready");
console.log("ready", ready);

const params = await call(`/api/auth/params?handle=${handle}`);
const authKey = await key(password, params.salt, params.iterations);
const reg = await call("/api/auth/register", {
  method: "POST",
  body: { handle, displayName: "Smoke Commander", salt: params.salt, iterations: params.iterations, authKey },
});
csrf = reg.csrf;
console.log("registered", reg.user.handle);

const countries = await call("/api/countries");
const target = countries.countries.find((c) => !c.owner);
await call(`/api/countries/${target.id}/claim`, { method: "POST", body: {} });
console.log("claimed", target.nameFa);

let dash = await call("/api/dashboard");
console.log("treasury", dash.state.treasury, "gdp", dash.country.gdp, "resources", dash.resources.length);

const buildings = await call("/api/buildings");
const plant = buildings.catalogue.find((b) => b.key === "power_plant");
await call("/api/buildings", { method: "POST", body: { countryId: target.id, building: "power_plant" } });
console.log("build started", plant.cost);

const research = await call("/api/research");
const tech = research.catalogue.find((t) => !t.unlocked);
await call("/api/research", { method: "POST", body: { countryId: target.id, tech: tech.key } });
console.log("research started", tech.key);

await call("/api/market/orders", {
  method: "POST",
  body: { countryId: target.id, resource: "steel", side: "sell", price: 25000, quantity: 100000 },
});
const market = await call("/api/market?resource=steel");
console.log("market sells", market.book.sells.length, "mine", market.mine.length);
if (market.mine[0]) {
  await call(`/api/market/orders/${market.mine[0].id}/cancel`, { method: "POST" });
  const after = await call("/api/market?resource=steel");
  console.log("cancel ok, open orders", after.mine.length);
}

await call("/api/tax", { method: "POST", body: { countryId: target.id, taxBp: 2200 } });
dash = await call("/api/dashboard");
console.log("tax", dash.state.taxBp, "orders", dash.orders.length, "research", dash.research?.tech);

const news = await call("/api/news");
console.log("news", news.news.length);
console.log("SMOKE OK");
