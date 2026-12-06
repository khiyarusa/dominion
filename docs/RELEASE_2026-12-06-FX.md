> **SUPERSEDED (2026-12-07):** the FX model described here was removed. See `ECONOMY_MODEL.md` and
> `RELEASE_2026-12-07-ECONOMY.md`.

# RELEASE NOTE — CURRENCY, TUTORIAL, THEMES, 60-COUNTRY SIMULATION

Date: 2026-12-06 (second iteration)

## 1. National currency and exchange rate

- Treasury, ledger, market, construction, research, army and war are all in **credits (اعتبار)**.
- Each country has an **fx rate** (`fx_bp`, 10000 = parity) tied to its real currency code.
- Tax revenue is converted at the rate; imports, recruitment, upkeep, operations and alliances carry
  an import premium when the currency is weak.
- The rate moves daily from stability, war exhaustion, debt and budget balance; inflation is derived.
- Two player actions (12 h cooldown): **devalue** (+1.2% GDP credits, fx −1200, satisfaction −3.5%)
  and **support** (−1.5% GDP, fx +800).
- Market prices remain in credits; the UI shows the local equivalent. No second order book.
- Full formulas and examples: `docs/ECONOMY_MODEL.md`.

## 2. Guided tutorial

After claiming a country, a four-step animated tutorial explains treasury/currency, energy→industry,
army supply, and market/diplomacy. It has progress motion (floating orbs, pulsing rings), a skip
button, and is marked done on the account (`users.tutorial_done`). It can be replayed conceptually by
the same flow; the flag is per account, not per device.

## 3. Themes and motion

- Four themes: **فرماندهی** (brass/navy), **نیمه‌شب** (violet/cyan), **صحرا** (sand/olive),
  **فولاد** (cyan/mono). Picker in Settings with live swatches; persisted in local storage.
- Smooth colour transitions on surfaces, buttons and inputs; page rise animation; war/capital pulses
  on the map; tutorial orbs and rings. All motion respects `prefers-reduced-motion`.
- No canvas/WebGL on the main screens; themes are pure CSS variables.

## 4. Copy cleanup

- Removed defensive lines such as “no bots / all trades are by players / no NPCs”.
- Market: “قیمت را عرضه و تقاضای کشورها تعیین می‌کند.”
- World: factual attribution instead of a promise about a future map.
- Select: removed the explanation of dormancy; onboarding and the map make it obvious.
- Auth: shorter, direct security note.

## 5. 60-country simulation

`scripts/sim-60.ts` (pure domain, no HTTP/DB) runs **60 countries for 365 days** plus **20
deterministic 36-tick wars**:

```
countries 60 · fx 7834…11244 (avg 9455) · bankrupt 0 · anomalies 0
treasury avg 252.6B · min 0 · max 2813.7B
wars 20 · decisive 15 (75%) · stalled 5 · avg 18 ticks
war cost at parity 61.5B → at fx 6000: 81.2B (+32%)
```

The run exposed a real balance bug: every region was defended by the **entire national army**, so
wars stalled (only 25% decisive). Defenders now project **45%** of their army per region (terrain and
fortification still apply); the same simulation then resolves 75% of operations in ~18 ticks (1.5 h).
No NaNs, negative resources, or out-of-bounds FX were produced.

## 6. Verification

- `pnpm -r typecheck`: all five workspaces pass.
- `pnpm -r test`: 14/14 pass.
- Local smoke (economy/construction/research/market/cancel), war smoke (capture/peace/NAP), currency
  smoke (devalue + cooldown + market FX), tutorial flag: pass.
- Production: migration `0007_tutorial` applied; the same currency/tutorial flow passed against the
  live Worker, then the test account/country was deleted. World remains empty (0 users, 0 owned).
- Both Workers deployed; admin console still uses password login (`amin`, MFA off by owner request).

## 7. Files worth reading

- `docs/ECONOMY_MODEL.md`
- `scripts/sim-60.ts` (reproducible simulator)
- `apps/web/src/Tutorial.tsx`, `apps/web/src/theme.ts`, `apps/web/src/WorldMap.tsx`
- `apps/player-worker/src/settle.ts` (FX + budget), `war.ts` (45% defence share)

## 8. Known limits

- Exchange rate is a single number per country; no per-commodity pricing or futures.
- The market has no automated liquidity; early worlds may have thin books.
- No WebSockets/cron on the free plan; ticks remain lazy.
- The map is status-only (no zoom/province borders).
- Sustained 500-user load test and real-device QA remain pending.
