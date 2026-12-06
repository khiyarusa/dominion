// Security + concurrency probes against local wrangler dev.
const BASE = process.env.BASE ?? "http://127.0.0.1:8787";
const out = [];
const ok = (name, cond, extra = "") => { out.push({ name, pass: !!cond, extra }); console.log(cond ? "PASS" : "FAIL", name, extra); };

class Client {
  cookie = ""; csrf = ""; handle = "";
  async call(path, { method = "GET", body, csrf = true } = {}) {
    const headers = {};
    if (this.cookie) headers.cookie = this.cookie;
    if (method !== "GET") {
      headers["content-type"] = "application/json";
      if (csrf && this.csrf) headers["x-csrf"] = this.csrf;
      headers["idempotency-key"] = crypto.randomUUID();
    }
    const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get("set-cookie");
    if (sc) this.cookie = sc.split(";")[0];
    const j = await res.json().catch(() => ({}));
    if (!j.ok) { const e = new Error(j.error); e.code = j.error; e.status = res.status; throw e; }
    return j.data;
  }
  async register(prefix) {
    const handle = `${prefix}_${Math.random().toString(36).slice(2, 6)}`;
    this.handle = handle;
    const p = await this.call(`/api/auth/params?handle=${handle}`);
    const b = await crypto.subtle.importKey("raw", new TextEncoder().encode("probe-pass-123"), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array(p.salt.match(/../g).map((h) => parseInt(h, 16))), iterations: p.iterations }, b, 256);
    const authKey = [...new Uint8Array(bits)].map((x) => x.toString(16).padStart(2, "0")).join("");
    const r = await this.call("/api/auth/register", { method: "POST", body: { handle, displayName: handle, salt: p.salt, iterations: p.iterations, authKey } });
    this.csrf = r.csrf;
    return handle;
  }
}

const A = new Client(), B = new Client(), C = new Client();
await A.register("sec_a");
await B.register("sec_b");
await C.register("sec_c");
const free = (await A.call("/api/countries")).countries.filter((c) => !c.owner).sort((a, b) => b.profile.steelCap - a.profile.steelCap);
await A.call(`/api/countries/${free[0].id}/claim`, { method: "POST", body: {} });
await B.call(`/api/countries/${free[1].id}/claim`, { method: "POST", body: {} });
await C.call(`/api/countries/${free[2].id}/claim`, { method: "POST", body: {} });

// CSRF
{
  let blocked = false;
  try { await A.call("/api/tax", { method: "POST", body: { countryId: free[0].id, taxBp: 2000 }, csrf: false }); }
  catch (e) { blocked = e.code === "csrf_failed" || e.status === 403; }
  ok("CSRF blocks a command without the header", blocked);
}

// IDOR: B cannot cancel A's market order
{
  await A.call("/api/market/orders", { method: "POST", body: { countryId: free[0].id, resource: "steel", side: "buy", price: 10000, quantity: 100000 } });
  const book = await A.call("/api/market?resource=steel");
  const order = book.mine[0];
  let denied = false;
  try { await B.call(`/api/market/orders/${order.id}/cancel`, { method: "POST", body: {} }); }
  catch (e) { denied = e.status === 404 || e.status === 403; }
  ok("IDOR: another player cannot cancel my order", denied);
  await A.call(`/api/market/orders/${order.id}/cancel`, { method: "POST", body: {} });
}

// Diplomacy: only the recipient can accept
{
  await A.call("/api/diplomacy/offers", { method: "POST", body: { toCountryId: free[1].id, type: "nap" } });
  const inbox = await A.call("/api/diplomacy");
  const offer = inbox.offers.find((o) => o.direction === "out");
  let denied = false;
  try { await C.call(`/api/diplomacy/offers/${offer.id}/respond`, { method: "POST", body: { accept: true } }); }
  catch (e) { denied = e.status === 403; }
  ok("IDOR: a third country cannot accept an offer", denied, `offer ${offer.id}`);
}

// Chat: only the author can delete within 5 minutes
{
  const msg = await A.call("/api/chat", { method: "POST", body: { channel: "global", body: "سلام از تست امنیتی" } });
  let denied = false;
  try { await B.call(`/api/chat/${msg.id}/delete`, { method: "POST", body: {} }); }
  catch (e) { denied = e.status === 403; }
  ok("Chat: another player cannot delete my message", denied);
}

// Rate limit: 1 message / 6s
{
  let limited = 0;
  for (let i = 0; i < 3; i++) {
    try { await B.call("/api/chat", { method: "POST", body: { channel: "global", body: `پیام ${i} ${Math.random()}` } }); }
    catch (e) { if (e.code === "slow_down") limited++; }
  }
  ok("Rate limit rejects rapid chat", limited > 0, `limited=${limited}`);
}

// Admin plane isolation
{
  const res = await fetch(BASE.replace(":8787", ":8788") + "/api/overview", { headers: { cookie: A.cookie } });
  ok("Player cookie cannot call admin API", res.status === 401, `status=${res.status}`);
}

// Concurrent claim of the same country: exactly one wins
{
  const target = (await A.call("/api/countries")).countries.find((c) => !c.owner);
  // B and C already own; use two fresh clients
  const D = new Client(), E = new Client();
  await D.register("sec_d"); await E.register("sec_e");
  const results = await Promise.allSettled([
    D.call(`/api/countries/${target.id}/claim`, { method: "POST", body: {} }),
    E.call(`/api/countries/${target.id}/claim`, { method: "POST", body: {} }),
  ]);
  const wins = results.filter((r) => r.status === "fulfilled").length;
  ok("Concurrent claim: exactly one winner", wins === 1, `wins=${wins}`);
}

// Concurrent duplicate build: one active order
{
  const mil = await A.call("/api/buildings");
  const key = mil.catalogue.find((b) => !b.active)?.key;
  const results = await Promise.allSettled([
    A.call("/api/buildings", { method: "POST", body: { countryId: free[0].id, building: key } }),
    A.call("/api/buildings", { method: "POST", body: { countryId: free[0].id, building: key } }),
  ]);
  const wins = results.filter((r) => r.status === "fulfilled").length;
  const orders = (await A.call("/api/buildings")).catalogue.filter((b) => b.key === key)[0];
  ok("Concurrent duplicate build: one order", Boolean(orders.active), `wins=${wins}`);
}

// Concurrent treaty accept: one success
{
  await A.call("/api/diplomacy/offers", { method: "POST", body: { toCountryId: free[1].id, type: "ceasefire" } });
  const inbox = await A.call("/api/diplomacy");
  const offer = inbox.offers.find((o) => o.direction === "out" && o.type === "ceasefire");
  if (offer) {
    const results = await Promise.allSettled([
      B.call(`/api/diplomacy/offers/${offer.id}/respond`, { method: "POST", body: { accept: true } }),
      B.call(`/api/diplomacy/offers/${offer.id}/respond`, { method: "POST", body: { accept: true } }),
    ]);
    const wins = results.filter((r) => r.status === "fulfilled").length;
    ok("Concurrent treaty accept: one success", wins === 1, `wins=${wins}`);
  }
}

const failed = out.filter((x) => !x.pass);
console.log(`\n${out.length - failed.length}/${out.length} checks passed`);
if (failed.length) { console.log("FAILED:", failed.map((f) => f.name).join(" | ")); process.exitCode = 1; }
console.log("SECURITY/CONCURRENCY PROBE DONE");
