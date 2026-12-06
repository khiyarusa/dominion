# ECONOMY MODEL — credits, output and deficits

Version 2026-12-07. Supersedes the FX model (removed).

## 1. One currency

- **Credit (اعتبار)** is the only settlement unit: treasury, ledger, market, construction, research,
  army, war, alliances and admin adjustments.
- A country's real national currency (IRR, CNY, EUR…) is **metadata only**. There is no fake
  exchange rate, no devalue action, no inflation index derived from FX.
- Removed: `fx_bp` simulation, `inflation_bp` display, `importPremium`, `localPerCredit`,
  `devalue`/`support`, the currency card and endpoint.

## 2. Reference GDP vs economic output

| Field | Meaning |
| --- | --- |
| `countries.gdp` | real-world reference GDP, used only for the country profile and starting profile. |
| `country_state.economic_output` | the in-game economy. Revenue, costs, ranking and war affordability use this. |

- At claim: `output = reference × 0.9`.
- Daily growth: `output × (1 + growth)` where
  `growth = 0.00004 + buildings×0.000012 + (stability−6000)×0.0000004 − war_exhaustion×0.0000004`,
  clamped to −0.002…0.012 per day (capped at 3 days per settlement).
- A country can improve output through buildings, research, stability and controlled territory;
  occupation, exhaustion and deficits reduce it.
- A small country can grow; a rich country still faces real trade-offs.

## 3. Budget

```
revenue = output × taxRate / 365 × compliance
costs   = output × (0.030 + 0.018) / 365
        + output × buildingUpkeepPerLevel × levels
        + militaryUpkeep
net     = revenue − costs
```

- `compliance = 0.78 + satisfaction/10000×0.22 + taxTech`.
- No debt field is used. A negative daily balance increases `deficit_days` and penalises stability
  and satisfaction; sustained deficits cut readiness. No money is created.
- Starting treasury = 2% of starting output. All money movements have a financial-ledger row.

## 4. Resources

Five resources only: **oil, energy, food, steel, industrial materials**.

- Aluminium + rare minerals were merged into **industrial materials**; existing balances were summed
  by migration.
- Production: oil/energy/food/steel/materials from national capacity × building/tech modifiers ×
  control × energy factor.
- Construction/recruitment consume steel and materials; war consumes oil and money.
- No workforce stat is simulated in this version.

## 5. War affordability

- Operation cost = `economic_output × 0.002`.
- Unit recruitment and upkeep use `economic_output`.
- A country with weak output cannot sustain a large war; no hidden FX multiplier exists.

## 6. Migration

- `0008_economy_simplify.sql`: adds `economic_output`/`deficit_days`; merges resource balances;
  retires legacy unit categories; forces MFA enrollment.
- `0009_admin_mfa.sql`: adds `mfa_confirmed`; resets legacy admin TOTP for enrollment.
- `0010_admin_cleanup.sql`: removes the unused `world.name` config; invalidates old sessions.
- Legacy columns `debt`, `fx_bp`, `inflation_bp` remain in the table for historical audit only and are
  no longer read by gameplay. A later cleanup migration can drop them after a backup.
