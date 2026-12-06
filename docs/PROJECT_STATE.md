# PROJECT STATE

Last updated: 2026-12-06

## Phase

- [x] Discovery and architecture documents
- [x] Owner directive: fully free, Cloudflare-only (D1 + Workers Free)
- [x] Stage 1 — foundation, identity, country data, command centre, economy, construction,
      research, market, news/rankings, independent admin console, deployment
- [x] Stage 2 — ownership, economy, construction, research, market, admin economy controls
- [x] Stage 3 — military, territory, phased war, diplomacy, alliances, notifications, admin world control
- [x] Stage 4 — chat (global/alliance/DM), profiles, onboarding, analytics, announcements, moderation, CI, backup
- [x] Stage 5 — security/concurrency probes (9/9), ledger reconciliation (0 variance), backup + restore drill, production burst test, CI
- [x] Post-launch UX release — readability/typography, world-status map, admin console redesign, password login, economy tuning
- [x] Currency release — national FX + import premium, guided tutorial, four themes, copy cleanup, 60-country simulation
- [x] Economy simplification — FX removed, single credit, economic output/deficit, materials merge, 5 units, 6 techs, external scheduler, admin MFA/RBAC/audit
- [ ] Public launch — owner approvals: rotate leaked credentials, change the admin password/enable MFA, decide Workers Paid/domain, sustained load test on staging

## Live

| Surface | URL |
| --- | --- |
| Player | https://dominion-player.z-e-u-s-r2oat3.workers.dev |
| Admin | https://dominion-admin.z-e-u-s-r2oat3.workers.dev |

Cloudflare resources: D1 `dominion-db` (57904eae-5f1e-4ef9-9dcc-ad4f67944635), Workers
`dominion-player`, `dominion-admin`. No paid plan, no domain, no R2, no Queues.

## Environment facts (verified)

- Node v22.23.5, pnpm 9.15.0, Wrangler 4.51.0 pinned.
- Local MySQL 8.4.7 exists but is unused by this app (free-tier decision).
- Playwright-core + headless Chromium available for visual QA after a local library bootstrap.
- 196 countries seeded from mledoze/countries (ODbL), World Bank WDI (CC BY 4.0), flagcdn.

## Security notices

- The Cloudflare API token and R2 key pair supplied in the brief are **compromised**; rotate them.
- Production secrets live only in Worker Secrets. `.secrets.env` (mode 600) and `.dev.vars` are
  git-ignored and must never be committed.
- The one-time admin bootstrap token is outside the repository at
  `/home/amin/dominion-admin-bootstrap.txt`; delete it after setup.

## Next action

Owner completes admin setup (TOTP), then Stage 2 starts with the world cron, daily fiscal settlement
and the full building/research catalogues.
