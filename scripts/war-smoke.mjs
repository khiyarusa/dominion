// End-to-end war/diplomacy test against local wrangler dev (dev-only force-tick route).
const BASE = process.env.BASE ?? "http://127.0.0.1:8787";

async function kdf(password, salt, iterations) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bytes = new Uint8Array(salt.match(/../g).map((h) => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: bytes, iterations }, base, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

class Client {
  cookie = "";
  csrf = "";
  name = "";
  async call(path, { method = "GET", body, idem } = {}) {
    const headers = {};
    if (this.cookie) headers.cookie = this.cookie;
    if (method !== "GET") {
      headers["content-type"] = "application/json";
      if (this.csrf) headers["x-csrf"] = this.csrf;
      headers["idempotency-key"] = idem ?? crypto.randomUUID();
    }
    const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get("set-cookie");
    if (sc) this.cookie = sc.split(";")[0];
    const json = await res.json().catch(() => ({}));
    if (!json.ok) {
      const err = new Error(`${path} -> ${res.status} ${json.error}`);
      err.code = json.error;
      err.status = res.status;
      throw err;
    }
    return json.data;
  }
  async register(handle) {
    this.name = handle;
    const p = await this.call(`/api/auth/params?handle=${handle}`);
    const authKey = await kdf("war-smoke-pass", p.salt, p.iterations);
    const r = await this.call("/api/auth/register", { method: "POST", body: { handle, displayName: handle, salt: p.salt, iterations: p.iterations, authKey } });
    this.csrf = r.csrf;
    return r;
  }
}

const A = new Client();
const B = new Client();
const suffix = Math.random().toString(36).slice(2, 6);
await A.register(`war_a_${suffix}`);
await B.register(`war_b_${suffix}`);

const countries = (await A.call("/api/countries")).countries.filter((c) => !c.owner);
await A.call(`/api/countries/${countries[0].id}/claim`, { method: "POST", body: {} });
await B.call(`/api/countries/${countries[1].id}/claim`, { method: "POST", body: {} });
console.log("claimed", countries[0].nameFa, "and", countries[1].nameFa);

const milA = await A.call("/api/military");
const inf = milA.catalogue.find((u) => u.key === "infantry");
await A.call("/api/military/recruit", { method: "POST", body: { type: "infantry", batches: 6 } });
console.log("recruited infantry, cost", inf.cost);

let mil = await A.call("/api/military");
console.log("units ready", mil.units.find((u) => u.key === "infantry")?.quantity);
const target = mil.targets.find((t) => t.country_id === countries[1].id);
if (!target) throw new Error("no target region");
await A.call("/api/operations", {
  method: "POST",
  body: { regionId: target.region_id, stance: "attrition", commitments: { infantry: mil.units.find((u) => u.key === "infantry").quantity } },
});
console.log("operation launched on", target.region_name);

let won = false;
for (let i = 0; i < 40; i++) {
  await A.call("/api/dev/force-tick", { method: "POST", body: {} });
  mil = await A.call("/api/military");
  if (mil.operations.length === 0) { won = true; break; }
}
console.log("operation finished:", won);

const regionsB = (await B.call("/api/military")).regions;
const occupied = regionsB.filter((r) => r.occupier_country_id);
console.log("occupied regions of B:", occupied.length, occupied.map((r) => r.name_fa).join(","));

const notifB = await B.call("/api/notifications");
console.log("B notifications:", notifB.notifications.length, "unread:", notifB.unread);

// peace: B offers, A accepts
await B.call("/api/diplomacy/offers", { method: "POST", body: { toCountryId: countries[0].id, type: "peace" } });
const dipA = await A.call("/api/diplomacy");
const offer = dipA.offers.find((o) => o.type === "peace" && o.direction === "in");
await A.call(`/api/diplomacy/offers/${offer.id}/respond`, { method: "POST", body: { accept: true } });
const afterPeace = (await B.call("/api/military")).regions;
console.log("occupied after peace:", afterPeace.filter((r) => r.occupier_country_id).length);

// NAP blocks war
await A.call("/api/diplomacy/offers", { method: "POST", body: { toCountryId: countries[1].id, type: "nap" } });
const dipB = await B.call("/api/diplomacy");
const nap = dipB.offers.find((o) => o.type === "nap" && o.direction === "in");
await B.call(`/api/diplomacy/offers/${nap.id}/respond`, { method: "POST", body: { accept: true } });
let blocked = false;
try {
  await A.call("/api/operations", { method: "POST", body: { regionId: target.region_id, stance: "attrition", commitments: { infantry: 5 } } });
} catch (e) {
  console.log("second attack error:", e.code);
  blocked = e.code === "non_aggression_pact" || e.code === "region_already_occupied";
}
console.log("NAP blocks attack:", blocked);

const treaty = (await A.call("/api/diplomacy")).treaties;
console.log("treaties:", treaty.map((t) => t.type).join(","));
console.log("WAR SMOKE OK");
