#!/usr/bin/env bash
# Restore DATABASE from a dump (this REPLACES current data!):  bash deploy/restore.sh /var/backups/maxora/db-XXXX.dump
set -euo pipefail
[ -f "${1:-}" ] || { echo "Usage: bash deploy/restore.sh <dump file>"; exit 1; }
read -r -p "Current database will be REPLACED. Type YES: " a; [ "$a" = YES ] || exit 1
docker stop maxora-backend
docker exec -i maxora-postgres pg_restore -U maxora -d maxora --clean --if-exists --no-owner < "$1"
docker start maxora-backend
echo "Restored."
