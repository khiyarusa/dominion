// One-time production admin bootstrap. Password and token come from env/files, never from source.
import { readFileSync } from "node:fs";
import { newTotpSecret } from "../packages/core/src/auth.ts";

const BASE = process.env.ADMIN;
const EMAIL = process.env.ADMIN_EMAIL ?? "admin@dominion.local";
const USERNAME = process.env.ADMIN_USERNAME ?? "amin";
const PASSWORD = process.env.ADMIN_PASSWORD;
const TOKEN_FILE = process.env.TOKEN_FILE ?? "/home/amin/dominion-admin-bootstrap.txt";

if (!BASE || !PASSWORD) throw new Error("ADMIN and ADMIN_PASSWORD are required");
const token = readFileSync(TOKEN_FILE, "utf8").match(/Token:\s*\n?\s*([a-f0-9]{16,})/)?.[1]
  ?? readFileSync(TOKEN_FILE, "utf8").trim().split("\n").pop().trim();

async function call(path, { method = "GET", body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: method === "GET" ? {} : { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await res.json();
  if (!j.ok) throw new Error(`${path} ${res.status} ${j.error}`);
  return j.data;
}
async function kdf(pw, salt, it) {
  const b = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array(salt.match(/../g).map((h) => parseInt(h, 16))), iterations: it }, b, 256);
  return [...new Uint8Array(bits)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

const status = await call("/api/setup/status");
console.log("setup status", status);
if (!status.needsSetup) { console.log("already initialized — nothing to do"); process.exit(0); }

const p = await call(`/api/auth/params?login=${encodeURIComponent(EMAIL)}`);
await call("/api/setup", {
  method: "POST",
  body: {
    token,
    email: EMAIL,
    username: USERNAME,
    displayName: "Amin",
    salt: p.salt,
    iterations: p.iterations,
    authKey: await kdf(PASSWORD, p.salt, p.iterations),
    totpSecret: newTotpSecret(),
    mfaRequired: false,
  },
});
console.log("admin created:", USERNAME);

const p2 = await call(`/api/auth/params?login=${encodeURIComponent(USERNAME)}`);
console.log("mfaRequired", p2.mfaRequired);
const authKey = await kdf(PASSWORD, p2.salt, p2.iterations);
const login = await call("/api/auth/login", { method: "POST", body: { login: USERNAME, authKey } });
console.log("password-only login OK", login.admin);
