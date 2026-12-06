// Local admin end-to-end: bootstrap, TOTP login, overview/world/config, screenshots.
import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { newTotpSecret, totpCode, base32Decode } from "../packages/core/src/auth.ts";

const BASE = process.env.ADMIN ?? "http://127.0.0.1:8788";
const HS = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const OUT = fileURLToPath(new URL("../docs/design/evidence/", import.meta.url));
const token = readFileSync(new URL("../apps/admin-worker/.dev.vars", import.meta.url), "utf8").match(/ADMIN_BOOTSTRAP_TOKEN=(\w+)/)[1];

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

const status = await call("/api/setup/status");
console.log("setup", status);
const email = process.env.EMAIL ?? "admin@dominion.local";
const password = process.env.PASS ?? "Adm1n-Dominion-Strong!";
const SECRET_FILE = fileURLToPath(new URL("../.cache/admin-totp", import.meta.url));
mkdirSync(fileURLToPath(new URL("../.cache/", import.meta.url)), { recursive: true });
let secret = existsSync(SECRET_FILE) ? readFileSync(SECRET_FILE, "utf8").trim() : newTotpSecret();
if (status.needsSetup) {
  const p = await call(`/api/auth/params?email=${encodeURIComponent(email)}`);
  await call("/api/setup", {
    method: "POST",
    body: { token, email, displayName: "Ops Lead", salt: p.salt, iterations: p.iterations, authKey: await kdf(password, p.salt, p.iterations), totpSecret: secret },
  });
  writeFileSync(SECRET_FILE, secret, { mode: 0o600 });
  console.log("admin created");
} else {
  // existing local admin: reuse the secret only if provided
  secret = process.env.TOTP_SECRET;
  if (!secret) throw new Error("TOTP_SECRET required for existing admin");
}

const p = await call(`/api/auth/params?email=${encodeURIComponent(email)}`);
const code = await totpCode(secret);
const login = await call("/api/auth/login", { method: "POST", body: { email, authKey: await kdf(password, p.salt, p.iterations), totp: code } });
csrf = login.csrf;
console.log("logged in", login.admin);

const overview = await call("/api/overview");
console.log("overview", { users: overview.users, owned: overview.owned, construction: overview.construction });
const world = await call("/api/world");
console.log("world", { flags: world.flags.length, operations: world.operations.length });
const users = await call("/api/users?q=");
console.log("users", users.users.length);

const browser = await chromium.launch({ executablePath: HS, headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR" });
await ctx.addCookies([{ name: "dmn_admin", value: cookie.split("=")[1], domain: "127.0.0.1", path: "/", httpOnly: true, secure: false, sameSite: "Strict" }]);
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: "networkidle" });
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}admin-overview-1440.png` });
await page.getByText("جهان", { exact: true }).click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}admin-world-1440.png` });
await browser.close();
console.log("ADMIN CHECK OK");
