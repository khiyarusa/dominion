const BASE = process.env.BASE ?? "http://127.0.0.1:8787";
let cookie = "", csrf = "";
async function call(path, { method = "GET", body } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (method !== "GET") { headers["content-type"] = "application/json"; if (csrf) headers["x-csrf"] = csrf; headers["idempotency-key"] = crypto.randomUUID(); }
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get("set-cookie");
  if (sc) cookie = sc.split(";")[0];
  const j = await res.json();
  if (!j.ok) { const e = new Error(j.error); e.code = j.error; e.status = res.status; throw e; }
  return j.data;
}
async function kdf(pw, salt, it) {
  const b = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array(salt.match(/../g).map((h) => parseInt(h, 16))), iterations: it }, b, 256);
  return [...new Uint8Array(bits)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const handle = "social_" + Math.random().toString(36).slice(2, 7);
const p = await call(`/api/auth/params?handle=${handle}`);
const reg = await call("/api/auth/register", { method: "POST", body: { handle, displayName: "Social Tester", salt: p.salt, iterations: p.iterations, authKey: await kdf("social-pass-123", p.salt, p.iterations) } });
csrf = reg.csrf;
const cs = (await call("/api/countries")).countries.filter((c) => !c.owner);
await call(`/api/countries/${cs[0].id}/claim`, { method: "POST", body: {} });
console.log("claimed", cs[0].nameFa);

const dash = await call("/api/dashboard");
console.log("onboarding", dash.onboarding);

const chat0 = await call("/api/chat?channel=global");
console.log("chat channels", chat0.channels);
const sent = await call("/api/chat", { method: "POST", body: { channel: "global", body: "سلام به همه فرماندهان — اولین پیام جهانی." } });
const chat1 = await call("/api/chat?channel=global");
console.log("messages", chat1.messages.length, "last", chat1.messages.at(-1)?.body?.slice(0, 20));

const pc = await call(`/api/profile/country/${cs[0].id}`);
console.log("country profile", { owner: pc.owner, army: pc.army.band, regions: pc.regions.length, rank: pc.rank });
const pp = await call(`/api/profile/player/${handle}`);
console.log("player profile", { handle: pp.player.handle, country: pp.country?.nameFa, rank: pp.rank });

let selfReport = false;
try { await call(`/api/chat/${sent.id}/report`, { method: "POST", body: { reason: "test" } }); }
catch (e) { selfReport = e.code === "self_report"; }
console.log("self report blocked", selfReport);

await call(`/api/chat/${sent.id}/delete`, { method: "POST", body: {} });
const after = await call("/api/chat?channel=global");
console.log("after delete", after.messages.length);
console.log("SOCIAL SMOKE OK", handle);
