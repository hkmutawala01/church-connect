#!/usr/bin/env bash
# Church Connect — restore + verification drill (release gate).
#
# Restores a backup into a SCRATCH database (never over production), then
# verifies row counts, row-level security coverage and that the accounting
# ledger still balances. A successful drill is required before real member
# or financial data goes live (docs/production/ACCEPTANCE.md).
#
# Usage:
#   DATABASE_OWNER_URL=postgres://postgres:…@127.0.0.1:5160/postgres \
#     RESTORE_FILE=/var/backups/church-connect-XXX.json.gz \
#     ./infrastructure/backup/restore.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export RESTORE_DB="${RESTORE_DB:-church_connect_drill}"

cd "$REPO_ROOT/packages/database"
npx tsx scripts/restore.ts
