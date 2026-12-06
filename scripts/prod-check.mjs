const BASE = process.env.BASE;
if (!BASE) throw new Error("BASE required");
let cookie = "", csrf = "";
async function call(path, { method = "GET", body } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (method !== "GET") {
    headers["content-type"] = "application/json";
    if (csrf) headers["x-csrf"] = csrf;
    headers["idempotency-key"] = crypto.randomUUID();
  }
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get("set-cookie");
  if (sc) cookie = sc.split(";")[0];
  const j = await res.json();
  if (!j.ok) throw new Error(`${path} ${res.status} ${j.error}`);
  return j.data;
}
async function kdf(pw, salt, it) {
  const b = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array(salt.match(/../g).map((h) => parseInt(h, 16))), iterations: it }, b, 256);
  return [...new Uint8Array(bits)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const handle = "prodcheck_" + Math.random().toString(36).slice(2, 6);
const p = await call(`/api/auth/params?handle=${handle}`);
const r = await call("/api/auth/register", { method: "POST", body: { handle, displayName: "Prod Check", salt: p.salt, iterations: p.iterations, authKey: await kdf("prod-check-pass", p.salt, p.iterations) } });
csrf = r.csrf;
const cs = (await call("/api/countries")).countries.filter((c) => !c.owner);
await call(`/api/countries/${cs[0].id}/claim`, { method: "POST", body: {} });
await call("/api/military/recruit", { method: "POST", body: { type: "infantry", batches: 1 } });
const mil = await call("/api/military");
console.log("military", { units: mil.summary.totalUnits, regions: mil.regions.length, targets: mil.targets.length, operations: mil.operations.length });
const dip = await call("/api/diplomacy");
console.log("diplomacy", { offers: dip.offers.length, treaties: dip.treaties.length, targets: dip.targets.length });
const notif = await call("/api/notifications");
console.log("notifications", notif.notifications.length);
const dash = await call("/api/dashboard");
console.log("dashboard", { treasury: dash.state.treasury, alerts: dash.alerts.length, news: dash.news.length });
console.log("PROD CHECK OK", handle);
