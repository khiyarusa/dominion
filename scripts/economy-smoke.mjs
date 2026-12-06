const BASE = process.env.BASE ?? "http://127.0.0.1:8787";
let cookie = "", csrf = "";
async function call(path, { method = "GET", body } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (method !== "GET") { headers["content-type"] = "application/json"; if (csrf) headers["x-csrf"] = csrf; headers["idempotency-key"] = crypto.randomUUID(); }
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
  const j = await res.json(); if (!j.ok) { const e = new Error(j.error); e.code = j.error; throw e; } return j.data;
}
async function kdf(pw, salt, it) {
  const b = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array(salt.match(/../g).map(h => parseInt(h, 16))), iterations: it }, b, 256);
  return [...new Uint8Array(bits)].map(x => x.toString(16).padStart(2, "0")).join("");
}
const handle = "eco_" + Math.random().toString(36).slice(2, 6);
const p = await call(`/api/auth/params?handle=${handle}`);
const r = await call("/api/auth/register", { method: "POST", body: { handle, displayName: "Economy Tester", salt: p.salt, iterations: p.iterations, authKey: await kdf("economy-pass-123", p.salt, p.iterations) } });
csrf = r.csrf;
const free = (await call("/api/countries")).countries.filter(c => !c.owner);
await call(`/api/countries/${free[0].id}/claim`, { method: "POST", body: {} });
const dash = await call("/api/dashboard");
console.log("state", { output: dash.state.economicOutput, treasury: dash.state.treasury, deficitDays: dash.state.deficitDays, currencyField: "currency" in dash });
console.log("resources", dash.resources.map(r => r.key).join(","));
const buildings = await call("/api/buildings");
const cheap = buildings.catalogue.reduce((a, b) => (a.cost.money < b.cost.money ? a : b));
await call("/api/buildings", { method: "POST", body: { countryId: free[0].id, building: cheap.key } });
console.log("built", cheap.key, "materials cost", cheap.cost.materials);
const market = await call("/api/market?resource=materials");
console.log("market materials", { feeBp: market.feeBp, currencyField: "currency" in market });
let gone = false;
try { await call("/api/currency", { method: "POST", body: { action: "devalue" } }); } catch (e) { gone = e.code === "not_found"; }
console.log("currency endpoint removed", gone);
console.log("ECONOMY SMOKE OK");
