# WORLD WAR III: DOMINION

Persistent, human-owned geopolitical strategy. One world. No turns. No NPCs.

- **Player:** https://mozmox.anony.ir (cPanel edge) · https://dominion-player.z-e-u-s-r2oat3.workers.dev
- **Admin (independent):** https://dominion-admin.z-e-u-s-r2oat3.workers.dev
- **Status:** Live on Cloudflare Free Tier ($0/month). Single-credit economy with output growth, construction, research, market, military, territory, war, diplomacy, alliances, chat, profiles, notifications, world-status map, and a redesigned admin console (analytics, announcements, moderation, world control, integrity checks, password/TOTP security). 15 unit tests, CI, D1 backup/restore, a 60-country engine simulation, four UI themes, admin MFA, a 5-minute external scheduler and an optional cPanel reverse-proxy edge.
- **Owner directive applied:** fully free, Cloudflare-only, portable to MySQL/VPS later.

## Documents

| Document | Contents |
| --- | --- |
| [STAGE_1_REPORT.md](docs/STAGE_1_REPORT.md) | Foundation, economy, market, admin, deployment |
| [STAGE_3_REPORT.md](docs/STAGE_3_REPORT.md) | Military, territory, war, diplomacy, alliances, notifications |
| [STAGE_4_REPORT.md](docs/STAGE_4_REPORT.md) | Social chat, profiles, onboarding, analytics, moderation, CI, backup |
| [STAGE_5_REPORT.md](docs/STAGE_5_REPORT.md) | Security/concurrency probes, integrity reconciliation, load numbers, restore drill, acceptance matrix |
| [RELEASE_2026-12-06.md](docs/RELEASE_2026-12-06.md) | Readability overhaul, world map, admin console redesign, admin login |
| [RELEASE_2026-12-07-ECONOMY.md](docs/RELEASE_2026-12-07-ECONOMY.md) | FX removal, output model, materials, scheduler, admin MFA |
| [ECONOMY_MODEL.md](docs/ECONOMY_MODEL.md) | Single-credit economy, output growth, deficit and war affordability |
| [BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md) | D1 export and restore drill |
| [FREE_TIER_ARCHITECTURE.md](docs/FREE_TIER_ARCHITECTURE.md) | D1/client-KDF/workers.dev deviations and the MySQL/VPS migration path |
| [CPANEL_DEPLOYMENT.md](docs/CPANEL_DEPLOYMENT.md) | Static frontend + PHP API proxy on cPanel |
| [PROJECT_STATE.md](docs/PROJECT_STATE.md) | Living checklist |
| [GDD.md](docs/GDD.md) | Full game design (economy, construction, research, war, diplomacy) |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | Target architecture (Workers + VPS parity) |
| [DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md) | Target MySQL schema (≈95 tables) |
| [ADMIN_SPECIFICATION.md](docs/ADMIN_SPECIFICATION.md) | DOMINION CONTROL specification |
| [UI_UX_SPECIFICATION.md](docs/UI_UX_SPECIFICATION.md) | Design system, RTL, screens, budgets |
| [SECURITY_PLAN.md](docs/SECURITY_PLAN.md) | Threat model and controls |
| [DEPLOYMENT_PLAN.md](docs/DEPLOYMENT_PLAN.md) | Environments, CI/CD, rollback, VPS |
| [IMPLEMENTATION_ROADMAP.md](docs/IMPLEMENTATION_ROADMAP.md) | Five stages |
| [DISCOVERY_REPORT.md](docs/DISCOVERY_REPORT.md) | Initial audit and blocker list |

## Repository layout

```
apps/player-worker   Hono API + static assets + D1 (Cloudflare)
apps/web             React 19 + Vite, RTL-first player UI
apps/admin-worker    separate Hono API, separate cookie/session/audit
apps/admin-web       separate React admin console
packages/core        pure domain, data, contracts, auth primitives
scripts/             data import, seed generation, smoke test, screenshots
deploy/cpanel        .htaccess + PHP proxy for the optional cPanel edge
docs/                product + engineering documentation
```

## Local development

```bash
export PATH="$HOME/.local/opt/node-v22.23.5-linux-x64/bin:$PATH"
pnpm install
cd apps/player-worker
npx wrangler d1 execute dominion-db --local --file=migrations/0001_init.sql
npx wrangler d1 execute dominion-db --local --file=migrations/0002_countries.sql
npx wrangler dev --local --port 8787     # API + built assets
pnpm --filter @dominion/web dev          # Vite on :5173 (proxy /api)
```

Secrets for local dev live in `apps/player-worker/.dev.vars` (git-ignored). Never commit
`.secrets.env`, `.dev.vars`, R2 keys or Cloudflare tokens.

## cPanel edge (optional)

A shared cPanel host cannot run Workers, so the game can also be served from a
normal domain by keeping the built UI in `public_html` and proxying `/api/*` to
the Worker. The Worker needs `PUBLIC_ORIGINS` (CSRF allowlist) and a
`TRUSTED_PROXY_KEY` secret so per-player rate limits see the real client IP.
See [docs/CPANEL_DEPLOYMENT.md](docs/CPANEL_DEPLOYMENT.md) and
[deploy/cpanel](deploy/cpanel). The admin console is never proxied.

## Principles enforced in code

- One country per user and one owner per country (DB unique index + conditional claim).
- Unowned countries are never simulated: no state, no production, no market orders.
- All money/resource mutations are integer, server-side, transactional, and idempotent.
- The client sends commands; it never sends balances, results or timestamps that matter.
- The admin plane is a different origin, Worker, cookie and session table.
