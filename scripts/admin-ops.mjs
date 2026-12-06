import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { totpCode } from "../packages/core/src/auth.ts";

const BASE = process.env.ADMIN ?? "http://127.0.0.1:8788";
const HS = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const OUT = fileURLToPath(new URL("../docs/design/evidence/", import.meta.url));
const secret = readFileSync(fileURLToPath(new URL("../.cache/admin-totp", import.meta.url)), "utf8").trim();
const email = "admin@dominion.local", password = "Adm1n-Dominion-Strong!";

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

const p = await call(`/api/auth/params?email=${encodeURIComponent(email)}`);
const login = await call("/api/auth/login", { method: "POST", body: { email, authKey: await kdf(password, p.salt, p.iterations), totp: await totpCode(secret) } });
csrf = login.csrf;
const analytics = await call("/api/analytics");
console.log("analytics", { active24h: analytics.active24h, owned: analytics.owned, trades: analytics.trade24h, treaties: analytics.treaties, messages: analytics.messages24h, top: analytics.top.length });
const ann = await call("/api/announce", { method: "POST", body: { title: "اطلاعیه آزمایشی", body: "این یک اعلان آزمایشی برای همه فرماندهان است.", audience: "all" } });
console.log("announce recipients", ann.recipients);
const reports = await call("/api/reports");
console.log("reports", reports.reports.length);
const chat = await call("/api/chat");
console.log("chat moderation messages", chat.messages.length);
const rec = await call("/api/reconcile");
console.log("reconcile", { ok: rec.ok, failed: rec.failed, checks: rec.checks.filter((x) => !x.ok).map((x) => x.key) });

const browser = await chromium.launch({ executablePath: HS, headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, locale: "fa-IR" });
await ctx.addCookies([{ name: "dmn_admin", value: cookie.split("=")[1], domain: "127.0.0.1", path: "/", httpOnly: true, secure: false, sameSite: "Strict" }]);
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: "networkidle" });
await page.waitForTimeout(600);
await page.getByText("آنالیتیکس", { exact: true }).click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}admin-analytics-1440.png` });
await page.getByText("جهان", { exact: true }).click();
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}admin-world-1440.png` });
await browser.close();
console.log("ADMIN OPS OK");
