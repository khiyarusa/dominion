import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";

const BASE = process.env.BASE ?? "http://127.0.0.1:8787";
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
  if (method !== "GET") { headers["content-type"] = "application/json"; if (csrf) headers["x-csrf"] = csrf; headers["idempotency-key"] = crypto.randomUUID(); }
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
  const j = await res.json(); if (!j.ok) throw new Error(`${path} ${j.error}`); return j.data;
}
const handle = "tut_" + Math.random().toString(36).slice(2, 6);
const p = await call(`/api/auth/params?handle=${handle}`);
const r = await call("/api/auth/register", { method: "POST", body: { handle, displayName: "New Commander", salt: p.salt, iterations: p.iterations, authKey: await kdf("tutorial-pass-123", p.salt, p.iterations) } });
csrf = r.csrf;
const free = (await call("/api/countries")).countries.filter((c) => !c.owner);
await call(`/api/countries/${free[0].id}/claim`, { method: "POST", body: {} });

const browser = await chromium.launch({ executablePath: HS, headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "fa-IR", isMobile: true, hasTouch: true });
await ctx.addCookies([{ name: "dmn_sid", value: cookie.split("=")[1], domain: "127.0.0.1", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}tutorial-390-1.png` });
await page.getByRole("button", { name: "بعدی" }).click();
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}tutorial-390-2.png` });
const dctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR" });
await dctx.addCookies([{ name: "dmn_sid", value: cookie.split("=")[1], domain: "127.0.0.1", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
const dp = await dctx.newPage();
await dp.goto(BASE, { waitUntil: "networkidle" });
await dp.waitForTimeout(1200);
await dp.screenshot({ path: `${OUT}tutorial-1440.png` });
await browser.close();
console.log("TUTORIAL SHOTS DONE", handle);
