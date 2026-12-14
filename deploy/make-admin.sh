#!/usr/bin/env bash
# Create/refresh the Super Admin login.  bash deploy/make-admin.sh you@email.com 'StrongPassword'
set -euo pipefail
cd "$(dirname "$0")/.."
[ $# -eq 2 ] || { echo "Usage: bash deploy/make-admin.sh EMAIL PASSWORD"; exit 1; }
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env exec \
  -e PLATFORM_SEED_EMAIL="$1" -e PLATFORM_SEED_PASSWORD="$2" backend \
  npx ts-node -r tsconfig-paths/register prisma/seed-platform.ts
