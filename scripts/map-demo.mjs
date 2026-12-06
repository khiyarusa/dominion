const BASE = process.env.BASE ?? "http://127.0.0.1:8787";
function client() {
  let cookie = "", csrf = "";
  return {
    get handle() { return this._h; },
    async call(path, { method = "GET", body } = {}) {
      const headers = {};
      if (cookie) headers.cookie = cookie;
      if (method !== "GET") { headers["content-type"] = "application/json"; if (csrf) headers["x-csrf"] = csrf; headers["idempotency-key"] = crypto.randomUUID(); }
      const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
      const sc = res.headers.get("set-cookie");
      if (sc) cookie = sc.split(";")[0];
      const j = await res.json();
      if (!j.ok) { const e = new Error(j.error); e.code = j.error; throw e; }
      return j.data;
    },
    async register(prefix) {
      const handle = `${prefix}_${Math.random().toString(36).slice(2, 6)}`;
      this._h = handle;
      const p = await this.call(`/api/auth/params?handle=${handle}`);
      const b = await crypto.subtle.importKey("raw", new TextEncoder().encode("map-demo-pass"), "PBKDF2", false, ["deriveBits"]);
      const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array(p.salt.match(/../g).map((h) => parseInt(h, 16))), iterations: p.iterations }, b, 256);
      const authKey = [...new Uint8Array(bits)].map((x) => x.toString(16).padStart(2, "0")).join("");
      const r = await this.call("/api/auth/register", { method: "POST", body: { handle, displayName: handle, salt: p.salt, iterations: p.iterations, authKey } });
      csrf = r.csrf;
      return handle;
    },
  };
}
const A = client(), B = client();
const a = await A.register("map_a");
const b = await B.register("map_b");
const free = (await A.call("/api/countries")).countries.filter((c) => !c.owner).sort((x, y) => y.profile.steelCap - x.profile.steelCap);
await A.call(`/api/countries/${free[0].id}/claim`, { method: "POST", body: {} });
await B.call(`/api/countries/${free[1].id}/claim`, { method: "POST", body: {} });
await A.call("/api/military/recruit", { method: "POST", body: { type: "infantry", batches: 8 } });
let mil = await A.call("/api/military");
const target = mil.targets.find((t) => t.country_id === free[1].id);
await A.call("/api/operations", { method: "POST", body: { regionId: target.region_id, stance: "blitz", commitments: { infantry: mil.units.find((u) => u.key === "infantry").quantity } } });
for (let i = 0; i < 40; i++) {
  await A.call("/api/dev/force-tick", { method: "POST", body: {} });
  mil = await A.call("/api/military");
  if (mil.operations.length === 0) break;
}
const map = await A.call("/api/world-map");
console.log(JSON.stringify({ handle: a, password: "map-demo-pass", target: free[1].nameFa, stats: map.stats, wars: map.wars.length }));
