# RELEASE — ECONOMY SIMPLIFICATION & ADMIN HARDENING (2026-12-07)

## 1. FX removed

- Deleted the active FX simulation, devalue/support actions, inflation display, import premium and
  local-currency conversion.
- One global currency: **اعتبار**.
- National currency codes remain profile metadata only.
- Legacy `fx_bp`/`inflation_bp`/`debt` columns are no longer read by gameplay; they remain for audit
  until a later cleanup migration.

## 2. Economic output

- Added `country_state.economic_output`; the reference `countries.gdp` is no longer the base for
  revenue or costs.
- Output starts at 90% of reference, grows with buildings/stability and shrinks under occupation,
  exhaustion and deficits.
- Revenue and costs use output. Military, construction, research, war and alliances are priced from
  output.
- Deficit replaces debt: no interest, no borrowing; `deficit_days` drives stability/satisfaction
  penalties and readiness cuts. No money is created.

## 3. Resources and units

- Aluminium + rare minerals merged into **industrial materials**. Five resources total:
  oil, energy, food, steel, materials. Existing balances are summed by migration.
- Unit catalogue reduced to five roles: infantry, armour, artillery, air, air defence.
  Naval/mech/interceptor variants removed (production had no units at migration time).
- Technology catalogue reduced to six meaningful entries; the duplicate percentage techs were removed.
- Research centre now applies its speed modifier; the dead fuel/experience stats were removed from
  the active unit catalogue.

## 4. Real-time

- Added `POST /api/internal/tick`, protected by `SCHEDULER_SECRET`.
- GitHub Actions workflow `.github/workflows/scheduler.yml` runs every 5 minutes on the public repo,
  ticking operations and completing due construction/research. It also expires diplomatic offers and
  treaties.
- Lazy settlement remains for economy, and every player read still catches up. This is a free
  compromise; a Cloudflare cron slot or Workers Paid would give in-platform scheduling.
- Settlements now decay war exhaustion and adjust readiness (previously only the unused daily job
  did this).

## 5. Admin

- MFA is **mandatory**: existing admins are reset to unconfirmed and must enroll a TOTP on first
  login (`mfa_confirmed`). Password-only login cannot bypass enrollment after confirmation.
- Static RBAC permission map added for roles; sensitive endpoints check permissions.
- Admin audit now stores `prev_hash`/`row_hash`; `/api/audit/verify` checks the chain.
- `market.fee_bp` and `economy.tax.default_bp` are now actually read by gameplay; the fake
  `world.name` key was removed.
- Admin can adjust a country treasury through a ledger-backed `admin_adjustment` with reason + audit.
- Public admin URL/login is protected by MFA and a strong password; TOTP secret is stored outside the
  repository.

## 6. Integrity

- Idempotency is reserved atomically (`status_code=0`) before executing a command; concurrent
  duplicates receive `request_in_progress`, and cached responses are returned after completion.
- Market matching excludes self-trade.
- Money movements continue to use the financial ledger; reconciliation endpoint returns zero
  variance on the verified world.

## 7. Migrations

- `0008_economy_simplify.sql`
- `0009_admin_mfa.sql`
- `0010_admin_cleanup.sql`

Production had **0 users, 0 owned countries, 0 states, 0 units, 0 operations, 0 market orders** at
migration time; no player data was reset.

## 8. Verification

- `pnpm -r typecheck`: 5/5 pass.
- `pnpm -r test`: 15/15 pass.
- web/admin builds pass.
- Local: smoke, war, economy smoke, admin MFA enrollment, audit chain verification, idempotency
  reservation, production economy smoke.
- Production scheduler tick returns `{ok:true}`; admin `/api/audit/verify` returns `broken: 0`;
  reconcile returns `ok:true, failed:0`.
- 60-country simulation: 15/20 decisive wars, no NaN/anomalies; passive economies can decline, active
  development is required (see `ECONOMY_MODEL.md`).

## 9. Remaining limitations

- External 5-minute scheduler is GitHub-dependent; no Cloudflare cron (free slots occupied).
- `dailySnapshot`/`budget_settlements` remain an unused future hook.
- RBAC roles are static; there is no admin role editor.
- Invite/admin second-approval workflow, event builder and backup UI are not implemented.
- No email verification/password reset for players.
- No VPS adapter/MySQL migration yet.
- Unit/tech model is simplified but naval/air geography is still not modelled.
