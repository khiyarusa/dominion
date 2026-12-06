// Visual QA screenshots (local dev). Usage: node scripts/shots.mjs
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const BASE = process.env.BASE ?? "http://127.0.0.1:8787";
const ADMIN = process.env.ADMIN ?? "http://127.0.0.1:8788";
const HS = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const OUT = fileURLToPath(new URL("../docs/design/evidence/", import.meta.url));
await mkdir(OUT, { recursive: true });

const handle = process.env.HANDLE ?? "smoke_cjt9o";
const password = process.env.PASS ?? "dominion-smoke-pass";

async function derive(password, salt, iterations) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bytes = new Uint8Array(salt.match(/../g).map((h) => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: bytes, iterations }, base, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const p = await (await fetch(`${BASE}/api/auth/params?handle=${handle}`)).json();
const authKey = await derive(password, p.data.salt, p.data.iterations);
const res = await fetch(`${BASE}/api/auth/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ handle, authKey }),
});
const body = await res.json();
if (!body.ok) throw new Error("login failed: " + body.error);
const token = res.headers.get("set-cookie").match(/dmn_sid=([^;]+)/)[1];
const meRes = await fetch(`${BASE}/api/me`, { headers: { cookie: `dmn_sid=${token}` } });
const meBody = await meRes.json();
if (meBody.ok && meBody.data.csrf) {
  await fetch(`${BASE}/api/tutorial/done`, {
    method: "POST",
    headers: { cookie: `dmn_sid=${token}`, "content-type": "application/json", "x-csrf": meBody.data.csrf },
    body: "{}",
  }).catch(() => {});
  await fetch(`${BASE}/api/chat`, {
    method: "POST",
    headers: { cookie: `dmn_sid=${token}`, "content-type": "application/json", "x-csrf": meBody.data.csrf },
    body: JSON.stringify({ channel: "global", body: "فرماندهان، وضعیت انرژی و فولاد را جدی بگیرید. بازار امشب داغ است." }),
  }).catch(() => {});
}

const browser = await chromium.launch({ executablePath: HS, headless: true, args: ["--no-sandbox", "--disable-gpu"] });

async function shots(name, width, height, dsf, routes) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dsf, locale: "fa-IR", isMobile: width < 600, hasTouch: width < 600 });
  await ctx.addCookies([{ name: "dmn_sid", value: token, domain: "127.0.0.1", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  const page = await ctx.newPage();
  for (const spec of routes) {
    const [r, action] = spec.split("@");
    await page.goto(`${BASE}/#/${r}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1000);
    if (action === "chat") {
      await page.getByText("گفتگو", { exact: true }).click();
      await page.waitForTimeout(1000);
    } else if (action === "profile") {
      await page.getByText("رنکینگ", { exact: true }).click();
      await page.waitForTimeout(800);
      const row = page.locator("main .rowlist button.row").first();
      if (await row.count()) { await row.click(); await page.waitForTimeout(900); }
    }
    const file = spec.replace("@", "-");
    await page.screenshot({ path: `${OUT}${name}-${file}.png`, fullPage: false });
    console.log("shot", name, file);
  }
  await ctx.close();
}

await shots("player-360", 360, 760, 2, ["dashboard", "economy", "market", "military", "diplomacy", "world", "world@chat", "world@profile"]);
await shots("player-390", 390, 844, 2, ["dashboard"]);
await shots("player-768", 768, 1024, 1, ["dashboard", "military"]);
await shots("player-1440", 1440, 900, 1, ["dashboard", "economy", "market"]);

const actx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR" });
const apage = await actx.newPage();
await apage.goto(ADMIN, { waitUntil: "networkidle" });
await apage.waitForTimeout(1200);
await apage.screenshot({ path: `${OUT}admin-setup-1440.png` });
const am = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "fa-IR", isMobile: true, hasTouch: true });
const amp = await am.newPage();
await amp.goto(ADMIN, { waitUntil: "networkidle" });
await amp.waitForTimeout(1200);
await amp.screenshot({ path: `${OUT}admin-390.png` });

await browser.close();
console.log("done");
