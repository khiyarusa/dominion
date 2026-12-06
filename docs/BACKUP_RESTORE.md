# BACKUP AND RESTORE — DOMINION (Cloudflare D1)

D1 is the only authoritative store. A backup is a full SQL export; it is only "valid" after a
restore test.

## Take a backup

```bash
export CLOUDFLARE_API_TOKEN=...        # scoped deploy token
export CLOUDFLARE_ACCOUNT_ID=...
./scripts/backup-d1.sh
```

The script writes `backups/dominion-<UTC stamp>.sql.gz` and a `.sha256` file. Store the archive
off-platform (encrypted, e.g. `age`/`gpg`) and keep 30 daily / 12 weekly copies.

Schedule it from CI (e.g. a nightly job) or an operator machine. Never run it from the Worker.

## Restore into a fresh database

1. `npx wrangler d1 create dominion-db-restore`
2. Apply the exported SQL:
   ```bash
   gunzip -c backups/dominion-<stamp>.sql.gz > /tmp/restore.sql
   cd apps/player-worker
   npx wrangler d1 execute dominion-db-restore --remote --file=/tmp/restore.sql
   ```
3. Verify:
   ```sql
   SELECT COUNT(*) FROM countries;            -- 196
   SELECT COUNT(*) FROM country_regions;      -- 980
   SELECT COUNT(*) FROM users;
   SELECT COUNT(*) FROM country_state;
   SELECT SUM(treasury) FROM country_state;   -- compare with the pre-incident value
   SELECT COUNT(*) FROM market_fills;
   ```
4. Point the Worker binding at the restored DB:
   - update `database_id` in `apps/player-worker/wrangler.jsonc` and `apps/admin-worker/wrangler.jsonc`
   - `npx wrangler deploy` for both Workers
5. Open the game, run `GET /api/ready`, and load two accounts' dashboards.
6. Re-run the reconciliation queries (ledger sums vs treasury, ownership uniqueness) before
   reopening trading.

## What a restore does not fix

- It restores to the last export; gameplay after that moment is lost. Record the exact timestamp.
- Sessions are included; revoke all sessions after a suspected compromise:
  `DELETE FROM sessions; DELETE FROM admin_sessions;`
- Rotate `SESSION_PEPPER`, `AUTH_PEPPER`, `ADMIN_TOTP_KEY`, `ADMIN_BOOTSTRAP_TOKEN` after an incident.

## Verified locally

`wrangler d1 export dominion-db --local --output /tmp/dominion-test-export.sql` produced a complete
191 KB SQL file containing schema + seed. A restore drill must be repeated against a fresh remote D1
before launch; it is listed as a Stage 5 gate.
