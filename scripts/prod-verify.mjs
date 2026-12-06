// Verifies production admin login (password-only) and core read endpoints.
const BASE = process.env.ADMIN;
const LOGIN = process.env.ADMIN_LOGIN ?? "amin";
const PASS = process.env.ADMIN_PASSWORD;
if (!BASE || !PASS) throw new Error("ADMIN and ADMIN_PASSWORD required");

let cookie = "", csrf = "";
async function call(path, { method = "GET", body } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (method !== "GET") { headers["content-type"] = "application/json"; if (csrf) headers["x-csrf"] = csrf; }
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

const params = await call(`/api/auth/params?login=${encodeURIComponent(LOGIN)}`);
const login = await call("/api/auth/login", { method: "POST", body: { login: LOGIN, authKey: await kdf(PASS, params.salt, params.iterations) } });
csrf = login.csrf;
console.log("login", login.admin);
const overview = await call("/api/overview");
console.log("overview", { users: overview.users, owned: overview.owned, construction: overview.construction, research: overview.research });
const security = await call("/api/security");
console.log("security", { admins: security.admins.length, mfa: security.admins[0]?.mfa_required, sessions: security.sessions });
const config = await call("/api/config");
console.log("config keys", config.config.map((c) => c.key).join(","));
const ops = await call("/api/operations");
console.log("operations", ops.operations.length);
const rec = await call("/api/reconcile");
console.log("reconcile", { ok: rec.ok, failed: rec.failed });
const world = await call("/api/world");
console.log("world flags", world.flags.map((f) => `${f.key}=${f.value_json}`).join(","));
console.log("PROD VERIFY OK");
