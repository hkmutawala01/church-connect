#!/usr/bin/env bash
# Church Connect — backup entrypoint.
#
# Runs the platform's self-contained logical backup (packages/database/
# scripts/backup.ts): every table dumped to a compressed JSON file,
# dependency-ordered for restore. Run from cron every 6 hours:
#   0 */6 * * * cd /opt/church-connect && DATABASE_OWNER_URL=… \
#     ./infrastructure/backup/backup.sh /var/backups/church-connect
#
# Production deployments with pg_dump available may substitute it — the
# restore-drill contract (restore.sh) stays the same.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT_DIR="${1:-/var/backups/church-connect}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
KEEP="${KEEP:-28}"

mkdir -p "$OUT_DIR"
cd "$REPO_ROOT/packages/database"
npx tsx scripts/backup.ts "$OUT_DIR/church-connect-$STAMP.json.gz"

# Prune old copies (KEEP newest).
ls -1t "$OUT_DIR"/church-connect-*.json.gz | tail -n +"$((KEEP + 1))" | while read -r old; do
  rm -f "$old"
  echo "[backup] pruned $old"
done
