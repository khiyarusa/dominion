import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";

const BASE = process.env.BASE ?? "http://127.0.0.1:8787";
const HANDLE = process.env.HANDLE ?? "map_a_ued2";
const PASS = process.env.PASS ?? "map-demo-pass";
const HS = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const OUT = fileURLToPath(new URL("../docs/design/evidence/", import.meta.url));

async function kdf(pw, salt, it) {
  const b = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array(salt.match(/../g).map((h) => parseInt(h, 16))), iterations: it }, b, 256);
  return [...new Uint8Array(bits)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
let cookie = "", csrf = "";
async function call(path, { method = "GET", body } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (method !== "GET") { headers["content-type"] = "application/json"; if (csrf) headers["x-csrf"] = csrf; }
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
  const j = await res.json(); if (!j.ok) throw new Error(j.error); return j.data;
}
const p = await call(`/api/auth/params?handle=${HANDLE}`);
const login = await call("/api/auth/login", { method: "POST", body: { handle: HANDLE, authKey: await kdf(PASS, p.salt, p.iterations) } });
csrf = login.csrf;
await call("/api/tutorial/done", { method: "POST", body: "{}" });
const token = cookie.split("=")[1];

const browser = await chromium.launch({ executablePath: HS, headless: true, args: ["--no-sandbox", "--disable-gpu"] });
for (const theme of ["command", "midnight", "desert", "steel"]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "fa-IR", isMobile: true, hasTouch: true });
  await ctx.addInitScript(`localStorage.setItem('dominion.theme','${theme}')`);
  await ctx.addCookies([{ name: "dmn_sid", value: token, domain: "127.0.0.1", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}theme-${theme}-390.png` });
  if (theme === "midnight") {
    await page.goto(`${BASE}/#/settings`, { waitUntil: "networkidle" });
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${OUT}theme-settings-390.png` });
  }
  await ctx.close();
}
await browser.close();
console.log("THEME SHOTS DONE");
