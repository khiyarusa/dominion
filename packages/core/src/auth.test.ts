import { describe, expect, it } from "vitest";
import { deriveAuthKey, hmacHex, newTotpSecret, safeEqualHex, sessionId, totpCode, verifyTotp } from "./auth.js";

describe("client KDF + server pepper", () => {
  it("derives the same key for the same salt and a different key for another salt", async () => {
    const saltA = "aa".repeat(16);
    const saltB = "bb".repeat(16);
    const a = await deriveAuthKey("correct horse battery staple", saltA, 100_000);
    const b = await deriveAuthKey("correct horse battery staple", saltA, 100_000);
    const c = await deriveAuthKey("correct horse battery staple", saltB, 100_000);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("peppers and compares in constant time", async () => {
    const key = "11".repeat(32);
    const h1 = await hmacHex("22".repeat(32), key);
    const h2 = await hmacHex("22".repeat(32), key);
    expect(h1).toBe(h2);
    expect(safeEqualHex(h1, h2)).toBe(true);
    expect(safeEqualHex(h1, h1.slice(0, -1) + "0")).toBe(false);
  });

  it("hashes session tokens", async () => {
    const h = await sessionId("token");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toBe(await sessionId("token2"));
  });
});

describe("TOTP", () => {
  it("verifies the current code and rejects a wrong one", async () => {
    const secret = newTotpSecret();
    const code = await totpCode(secret);
    expect(code).toMatch(/^\d{6}$/);
    expect(await verifyTotp(secret, code)).toBe(true);
    expect(await verifyTotp(secret, "000000")).toBe(false);
  });
});
