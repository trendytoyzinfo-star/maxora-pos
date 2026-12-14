#!/usr/bin/env bash
# Daily backup: database + uploads, keeps 7 days. Cron installs this (see DEPLOY.md).
set -euo pipefail
DIR="${BACKUP_DIR:-/var/backups/maxora}"; mkdir -p "$DIR"
TS=$(date +%Y%m%d-%H%M%S)
docker exec maxora-postgres pg_dump -U maxora -Fc maxora > "$DIR/db-$TS.dump"
docker run --rm -v maxora_uploads_data:/d:ro -v "$DIR":/b alpine tar czf "/b/uploads-$TS.tgz" -C /d .
find "$DIR" -type f \( -name 'db-*.dump' -o -name 'uploads-*.tgz' \) -mtime +7 -delete
echo "Backup ok: $DIR ($TS)"
