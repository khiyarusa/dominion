# CURRENCY MODEL — credits and national currencies

The game uses one international settlement unit and one exchange rate per country. It is deliberately
small enough to reason about in a 3-minute session, but it connects the budget, imports and war.

## 1. Units

| Concept | Meaning |
| --- | --- |
| **Credit (اعتبار)** | The international unit. Treasury, ledger, market prices, construction, research, army and war costs are all in credits. |
| **National currency** | Each country keeps its ISO currency code (IRR, CNY, EUR…). It is a *rate*, not a second ledger. |
| `fx_bp` | Value of the national currency, in basis points of parity. `10000` = parity. `8000` = the currency lost 20% of its value. |
| `localPerCredit` | `10000 / fx_bp`. How many national units one credit buys. |

Display: «۱ اعتبار = ۱.۱۴ ZAR» and «ارزش پول ملی: ۸۸٪».

## 2. What the rate changes

1. **Tax revenue in credits**: `gdp × taxRate / 365 × compliance × fx/10000`. A weaker currency
   collects less hard currency for the same nominal tax.
2. **Import premium**: `1 + max(0, (10000 − fx)/10000) × 0.8`. It multiplies:
   - building and research money costs,
   - army recruitment money costs,
   - daily military upkeep,
   - operation launch cost,
   - alliance founding cost.
3. **Satisfaction**: below `fx = 7000`, daily satisfaction decays; above `11000`, it recovers slowly.
4. **Market display**: prices stay in credits; the market shows each country's local equivalent.
   Sellers and buyers never need a second order book.

At `fx = 6000`, war costs ~32% more than at parity; at `fx = 12000`, imports are ~16% cheaper.

## 3. How the rate moves

Each settlement computes a target and moves 6% of the gap per elapsed day (capped at 3 days per
materialisation):

```
target = 10000
       + (stability − 6000) × 0.4
       − war_exhaustion × 0.6
       − (debt / gdp) × 2000
       + (budget_balance ≥ 0 ? 250 : −400)
clamp(target, 4000, 14000)
```

So: stability and surplus strengthen the currency; debt, war exhaustion and deficits weaken it.
`inflation_bp` is derived as `(10000 − fx) / fx × 10000` and shown as inflation.

## 4. Player actions (12 h cooldown)

| Action | Immediate effect | Trade-off |
| --- | --- | --- |
| **Devalue** | +1.2% of GDP in credits, `fx −1200` | satisfaction −3.5%, inflation jumps, imports and war become more expensive |
| **Support** | costs 1.5% of GDP, `fx +800` | immediate budget hit, stronger currency and cheaper imports |

Both are recorded in the financial ledger (`currency.devalue` / `currency.support`) and the audit log.

## 5. Why this is simple enough

- One reserve ledger; no multi-currency order matching.
- One number (`fx_bp`) drives every conversion.
- The same number explains three visible outcomes: budget, import costs, war cost.
- The player has exactly two levers and a 12-hour cooldown.

## 6. Worked example (China, 273B credits treasury, fx 100%)

- Daily tax revenue: ~8.8B credits.
- A new power plant: ~29B credits.
- Launching an operation: ~15B credits.
- Devalue once: treasury +31B, `fx → 8800`; operation cost rises to ~17B and daily upkeep by ~10%.
- Two devaluations without recovery: `fx 7600`; war costs +19%, tax revenue −24%.
