import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";

const BASE = process.env.ADMIN ?? "http://127.0.0.1:8788";
const USER = process.env.ADMIN_USERNAME ?? "amin";
const PASS = process.env.ADMIN_PASSWORD;
const HS = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const OUT = fileURLToPath(new URL("../docs/design/evidence/", import.meta.url));
if (!PASS) throw new Error("ADMIN_PASSWORD required");

const browser = await chromium.launch({ executablePath: HS, headless: true, args: ["--no-sandbox", "--disable-gpu"] });
async function shot(width, height, dsf, name) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dsf, locale: "fa-IR", isMobile: width < 600, hasTouch: width < 600 });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  await page.getByRole("textbox").first().fill(USER);
  await page.locator('input[type="password"]').fill(PASS);
  await page.getByRole("button", { name: "ورود" }).click();
  await page.waitForTimeout(1600);
  await page.screenshot({ path: `${OUT}${name}-overview.png` });
  for (const [label, file] of [["کاربران", "users"], ["کشورها", "countries"], ["جهان", "world"], ["تحلیل", "analytics"], ["پیکربندی", "config"], ["امنیت", "security"], ["حسابرسی", "audit"]]) {
    const link = page.getByRole("button", { name: label, exact: true });
    if (await link.count()) {
      await link.first().click();
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${OUT}${name}-${file}.png` });
    }
  }
  await ctx.close();
}
await shot(1440, 950, 1, "admin");
await shot(390, 844, 2, "admin-mobile");
await browser.close();
console.log("ADMIN SHOTS DONE");
