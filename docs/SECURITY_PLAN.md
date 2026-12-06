> **Implementation note (2026-12-07):** production admin MFA is enforced with first-login TOTP enrollment; admin audit is hash-chained; RBAC is a static role map. The D1 deployment uses one database binding for both Workers, so database-level separation remains a documented limitation.

# SECURITY PLAN — WORLD WAR III: DOMINION

Adversary assumption: a public, competitive game with money-like resources, persistent ownership and
a separate admin plane. Every request is hostile until proven otherwise.

---

## 1. Trust boundaries

```
browser (untrusted)  ──TLS──▶  player-worker  ──Hyperdrive/TLS──▶  MySQL
                                   │
                                   ├── Queues (at-least-once)
                                   └── Channel DO (fan-out only)

browser (untrusted)  ──TLS──▶  admin-worker  ──Hyperdrive/TLS──▶  MySQL (admin DB user)
   + Cloudflare Access (optional outer gate)      + mandatory TOTP
```

- The client sends **commands and intents only**. It never sends balances, results, prices it "got",
  timestamps that matter, or ownership.
- The Worker is authoritative for authn, authz, validation, transactions and event emission.
- MySQL is authoritative for state. Durable Objects, KV, R2, caches and React hold **no** authority.

---

## 2. Authentication

### Players
- E-mail + password; Argon2id (WASM, `m=19456 KiB, t=2, p=1` tuned to 40–60 ms on Workers Paid),
  unique 16-byte salt, pepper from a Worker secret (HMAC pre-hash) so a DB dump alone is not enough
  to crack offline.
- Session token: 32 CSPRNG bytes, base64url, returned once; DB stores `SHA-256(token)`.
  Cookie: `__Host-dmn_sid`; `Secure; HttpOnly; SameSite=Lax; Path=/`; 30-day rolling, 90-day
  absolute cap. Rotation on login and on privilege change; old session revoked.
- Password reset: single-use token (hashed at rest), 30 min TTL, invalidates all sessions on use.
- E-mail verification required before claiming a country (prevents throwaway multi-accounting).
- Optional TOTP for players (recommended after 7 days).
- Turnstile on signup, login failures > 3, and password reset.
- Breach checks: optional k-anonymity lookup at signup only; never send the password to a third party.

### Admins
- Separate table, separate cookie (`__Host-dmn_admin`), separate signing key.
- Password + **mandatory TOTP**; TOTP secret encrypted at rest with a key from Worker Secrets
  (envelope encryption; key never in the DB).
- 12 h idle / 24 h absolute session; re-authentication (fresh TOTP) for: role change, ban, balance
  adjustment, dangerous config, world pause, backup restore.
- Lockout after 5 failures per account and per IP; alert on any successful login from a new ASN.
- No public registration. One-time bootstrap token, single use, expiring, deleted after use.

### Machine/deploy
- Scoped Cloudflare API tokens only, never a Global API Key. Two tokens:
  - `deploy-production`: Workers Scripts:Edit, Hyperdrive:Edit, Queues:Edit, R2:Edit (bucket-scoped
    if possible), Account Settings:Read — restricted to this account.
  - `diagnostics-readonly`: Workers Scripts:Read, Hyperdrive:Read, Queues:Read, R2:Read, Analytics:Read.
- Stored in GitHub Environments / CI secret store, never in the repo, never echoed (`set +x`,
  masked variables), never passed as CLI args where `ps` can see them.
- Wrangler authenticates via `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` env vars.

---

## 3. Authorization

- **Ownership is derived from the session**, never from the request body:
  `SELECT id FROM countries WHERE owner_id = :sessionUserId`.
- Every command declares a permission (`country.write`, `market.trade`, `military.command`,
  `diplomacy.negotiate`, `alliance.manage`, `admin.*`). The service checks it against the loaded
  aggregate; route middleware alone is not enough.
- Object-level checks: a player may only read/modify their own country's private data, their
  alliance's private channel, and conversations they participate in.
- Ownership transfer, admin hold, and forced peace are admin-only and audited.
- The admin plane re-checks role permission server-side for every request; UI hiding is cosmetic.

---

## 4. Web hardening

| Control | Implementation |
| --- | --- |
| CSRF | SameSite=Lax + double-submit token (`X-CSRF` must equal the session's CSRF cookie, compared in constant time) + `Origin` allowlist on all mutations (`PUBLIC_ORIGINS` adds the cPanel edge; no wildcard) |
| XSS | React escaping by default; **no `dangerouslySetInnerHTML`** except admin-authored markdown rendered by a strict sanitizer (DOMPurify-equivalent allowlist, no scripts/styles/iframes) |
| CSP | `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://media.<domain>; connect-src 'self' wss://game.<domain>; frame-ancestors 'none'; base-uri 'none'; form-action 'self'` |
| Headers | HSTS (2 y, preload), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` minimal, `Cross-Origin-Opener-Policy: same-origin` |
| Clickjacking | `frame-ancestors 'none'` + `X-Frame-Options: DENY` |
| CORS | No wildcard. Player API allows only `https://game.<domain>`; admin API only `https://admin.<domain>`; credentials allowed explicitly |
| WebSocket | Upgrade requires session cookie + `Origin` match + per-user connection cap; messages are JSON-schema validated; binary rejected |
| Input | zod at the edge, strict unknown-key rejection, length caps, enum allowlists, numeric ranges; JSON body ≤ 64 KB (uploads separately capped) |
| SQL | Parameterised only (Drizzle / prepared statements). No string interpolation of user values. Admin has **no SQL console** |
| Open redirects | Redirect targets are constants or allowlisted paths |
| Cache | `Cache-Control: no-store` on authenticated API; static assets hashed immutable |
| Email | SPF/DKIM/DMARC on the sending domain; links use a signed token, not user-supplied URLs |

---

## 5. Rate limiting and abuse

| Layer | Limit (defaults, configurable) |
| --- | --- |
| Edge (Cloudflare WAF/rate rules) | 300 req/min per IP on `/api/*`; 20/min on auth endpoints |
| Session (DO token bucket) | commands 30/min, market orders 10/min, messages 6/min, reports 3/hour |
| Per action (DB) | construction 1 per 30 s per family, research 1 active, treaty offer 1 per target per 10 min |
| Signup | 3/hour per IP, 5/day per ASN, Turnstile, e-mail verification |
| Chat | global 1 msg/30 s, DM 10/min, alliance 20/min; duplicate-content detection |
| Admin | 60 req/min, 5 failed logins → 15 min lockout, alert |

Anti-multi-accounting: e-mail verification, device/IP signals (hashed, not raw), one-country-per-
user DB constraint, new-player protection, and a review queue for "same behaviour, new account"
patterns. No browser fingerprinting beyond what is necessary; document it in the privacy notice.

---

## 6. Game-integrity threat model (cheating)

| Attack | Mitigation |
| --- | --- |
| Forged resource/treasury values in request | ignored; server reads state under lock |
| Replayed command (double spend) | idempotency key + unique constraint; response replay |
| Race on country claim | conditional `UPDATE ... WHERE owner_id IS NULL` + unique index |
| Two tabs cancel/build simultaneously | active-order partial unique index; second fails honestly |
| Market self-trade / wash trading | `buyer_country != seller_country`; fee always charged; analytics flag |
| Market price manipulation across accounts | trade fee, escrow, per-country order caps, report for review; no bot liquidity |
| Unit in two battles | `operation_forces` lock + `SELECT ... FOR UPDATE` on units |
| Battle result tampering | deterministic PRNG seeded from persisted values; results recomputable and audited |
| Client clock manipulation | all durations from server `nowUtcMs`; client time only for display |
| Duplicate treaty acceptance | conditional status update in a transaction |
| Privilege escalation via admin routes | separate Worker/origin/cookie/table; permission check server-side |
| Resource duplication via cancel/refund | refund policy validated against `cost_paid`, ledger-derived, never client-supplied |
| Negative balance exploit | `CHECK` + domain validation + ledger reconciliation |
| Info leak (enemy exact strength) | banded intel with confidence; no exact numbers in DTOs for non-participants |

---

## 7. Credential handling for the credentials supplied in the brief

The brief included an account API token and an R2 key pair in plaintext. They are treated as
**already compromised**.

Required actions (owner):
1. **Rotate the API token** in the Cloudflare dashboard after the scoped tokens are created.
2. **Rotate the R2 access key** when R2 is enabled; delete the old key.
3. Never reuse these values in `.env` files, CI, screenshots, chat or commits.
4. Do not create a Global API Key. If one exists, delete it and use scoped tokens only.

Handling rules for this project:
- Local development: `.dev.vars` (git-ignored, mode 600) or an exported env file outside the repo.
- CI: repository/environment secrets, masked; deploy steps run with `set +x`.
- Production: `wrangler secret put` for application secrets; `CLOUDFLARE_API_TOKEN` only in the
  deploy environment.
- Verification without exposure: `wrangler whoami` prints the account and token **permissions**
  summary; it is run in CI with output filtered to non-sensitive lines. Tokens are never printed by
  our scripts (verified in discovery: probes read from env and printed only status codes).

Minimum permission sets are listed in §2. The account currently exposes an unverifiable token; until
rotated, it must not be used for unattended deployment.

---

## 8. Data protection and privacy

- Collect the minimum: e-mail, handle, password hash, locale, coarse session metadata (hashed IP,
  user agent), gameplay state. No phone, no address, no payment data in v1.
- IPs are stored only as `SHA-256(ip + pepper)` for abuse handling; raw IPs live in edge logs for
  ≤ 7 days.
- Chat is retained 180 days (global) / 1 year (DM), except reported content retained until case
  closure + 90 days.
- Account deletion: 30-day grace, then pseudonymise the user (handle → `former_player_<id>`), keep
  country history and ledgers (financial integrity) without personal identifiers.
- Admin access to player data is audited; support sees masked e-mail by default, unmask requires
  `users.read_pii` and a reason.
- No third-party analytics scripts. First-party, aggregated events only; no cross-site tracking.
- Privacy notice + terms must be reviewed by the owner (not legal advice).

---

## 9. Secrets inventory (names only, never values)

| Name | Where | Purpose |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | CI deploy env | Wrangler auth (scoped) |
| `CLOUDFLARE_ACCOUNT_ID` | CI deploy env | account selector |
| `DATABASE_URL` / `MIGRATION_DATABASE_URL` | CI + local `.dev.vars` | migrations and admin tooling |
| `SESSION_PEPPER` | Worker secret | HMAC for session/idempotency keys |
| `PASSWORD_PEPPER` | Worker secret | Argon2 pre-hash |
| `CSRF_SECRET` | Worker secret | CSRF token binding |
| `TOTP_ENC_KEY` | Worker secret | admin TOTP envelope encryption |
| `ADMIN_BOOTSTRAP_TOKEN` | Worker secret (temporary) | one-time first admin |
| `EMAIL_API_KEY` | Worker secret | transactional e-mail |
| `TURNSTILE_SECRET` | Worker secret | bot protection |
| `SENTRY_DSN` (optional) | Worker secret | error reporting |
| `BACKUP_ENCRYPTION_KEY` | CI secret | encrypt dumps before R2 |
| `PUBLIC_ORIGINS` | Worker var | extra CSRF origins for a reverse-proxied edge (comma list) |
| `TRUSTED_PROXY_KEY` | Worker secret | lets a reverse proxy supply the real client IP for rate limits |

Rotation: quarterly for peppers (versioned hash prefix so old sessions/hashes can migrate), on
suspicion immediately, and on any admin departure.

### Reverse proxy (cPanel edge)

The optional cPanel deployment terminates TLS with Apache, serves static assets, and forwards
only `/api/*` to the Worker. The proxy is not an open relay (constant upstream, path prefix
check, 256 KiB body cap, 22 s timeout) and forwards only the game session cookie. The Worker
trusts `X-DMN-Client-IP` only when `X-DMN-Proxy-Key` matches `TRUSTED_PROXY_KEY`; otherwise it
falls back to `cf-connecting-ip`. The proxy key lives outside `public_html` at
`~/dominion-proxy.key` (mode 600) and is never committed.

---

## 10. Backup and restore security

- Nightly logical dump (`--single-transaction --routines --triggers`), compressed, encrypted with
  `age`/AES-256-GCM using `BACKUP_ENCRYPTION_KEY`, uploaded to R2 private bucket, object-lock/
  versioning on, lifecycle 30 days.
- Restore drill weekly into a scratch schema; verify row counts, ledger sums, and a random country's
  dashboard; record duration in `backup_records`.
- Backups never contain plaintext secrets (they contain password hashes and encrypted TOTP secrets;
  the encryption key is separate).
- Access to the backup bucket is limited to the backup token; no public bucket policy, ever.

---

## 11. Incident response (abbreviated runbook)

| Severity | Example | First 15 min | Then |
| --- | --- | --- | --- |
| P0 | Ledger mismatch, ownership corruption, admin compromise | Freeze affected subsystem (`world.pause`), revoke admin sessions, snapshot DB, rotate secrets | Root cause, reconcile ledger, public status note, post-mortem |
| P1 | Duplicate settlement, market double-fill, auth bypass | Disable the endpoint/feature flag, preserve logs, notify owner | Fix, replay/rollback via ledger entries, regression test |
| P2 | Abuse wave, spam, minor data leak | Rate limit tightening, mute/ban, purge sessions | Moderation report, policy update |
| P3 | Cosmetic/UX defect | Ticket | Normal release |

Contacts and escalation are documented in `DEPLOYMENT_PLAN.md §10`. Status page copy is prepared in
advance (Persian + English).

---

## 12. Security testing gates (per stage)

- **Static**: TypeScript strict, ESLint security rules, `npm audit`/`osv-scanner`, secret scanning
  (gitleaks) in CI, dependency pinning + lockfile review.
- **Auth**: session fixation, cookie flags, CSRF bypass attempts, session revocation, TOTP replay,
  rate-limit bypass via X-Forwarded-For, admin/player cross-origin calls.
- **Authorization**: IDOR matrix (every endpoint × every role × other-user object), ownership spoof.
- **Injection**: SQLi fuzz on all string fields, JSON depth/size bombs, prototype pollution keys
  (`__proto__`, `constructor`), stored XSS in handle/alliance names/messages, markdown sanitiser.
- **Business logic**: double-spend, negative amounts, race conditions (parallel claim/build/trade),
  refund duplication, treaty double-accept, battle unit reuse.
- **Infra**: headers/CSP scan, TLS, DNS, exposed debug routes, error verbosity, rate limits.
- **Load-adjacent**: 500 concurrent command bursts to prove idempotency and deadlock retry.
- Every finding gets an ID, severity, owner, fix, and a regression test. Stage 5 blocks launch on any
  open high/critical finding.

---

## 13. Security acceptance criteria

1. No credential in the repository, git history, build output, or client bundle (verified by
   `gitleaks` + a bundle grep in CI).
2. Player session cannot reach any admin route (403 + audit).
3. Every mutating endpoint is idempotent and CSRF-protected.
4. Concurrent duplicate claim → exactly one owner; concurrent duplicate build → exactly one order;
   concurrent market fills → conserved escrow.
5. All money changes are ledger-backed; reconciliation variance is zero in tests.
6. Admin MFA cannot be bypassed; self-approval of dangerous config is impossible.
7. CSP blocks inline script; no `unsafe-inline`/`unsafe-eval`.
8. Rate limits verified by an automated burst test.
9. Backup restore reproduces a checksum-identical ledger sum.
10. Incident runbook executed as a tabletop exercise before launch.
