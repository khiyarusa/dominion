#!/usr/bin/env bash
# Encrypted-at-rest on disk is the operator's responsibility; this produces a plain SQL
# export, gzips it and records a SHA-256. Run from CI or an operator shell, never in the Worker.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${CLOUDFLARE_API_TOKEN:?CLOUDFLARE_API_TOKEN is required}"
: "${CLOUDFLARE_ACCOUNT_ID:?CLOUDFLARE_ACCOUNT_ID is required}"

mkdir -p backups
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="backups/dominion-${STAMP}.sql"

echo "exporting D1 dominion-db -> ${OUT}"
( cd apps/player-worker && npx wrangler d1 export dominion-db --remote --output "../../${OUT}" )

gzip -9 "${OUT}"
sha256sum "${OUT}.gz" > "${OUT}.gz.sha256"
echo "done: ${OUT}.gz"
cat "${OUT}.gz.sha256"
