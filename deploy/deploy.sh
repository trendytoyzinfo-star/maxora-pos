#!/usr/bin/env bash
# Build + (re)start Maxora. Safe to re-run for every update.
#   first time:  bash deploy/deploy.sh <ip-or-domain>   (e.g. 65.1.2.3  or  pos.example.com)
#   updates:     git pull && bash deploy/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
ENVF=deploy/.env
rnd() { openssl rand -hex 32; }
setv() { # setv KEY VALUE  (only if currently empty/missing)
  if grep -q "^$1=" "$ENVF"; then
    if [ -z "$(grep "^$1=" "$ENVF" | head -1 | cut -d= -f2-)" ]; then sed -i "s|^$1=.*|$1=$2|" "$ENVF"; fi
  else echo "$1=$2" >> "$ENVF"; fi
}

if [ ! -f "$ENVF" ]; then
  cp deploy/.env.production.example "$ENVF"; chmod 600 "$ENVF"
  host="${1:-}"
  [ -n "$host" ] || { echo "First run needs the server IP or domain: bash deploy/deploy.sh 65.1.2.3"; rm -f "$ENVF"; exit 1; }
  if [[ "$host" =~ ^[0-9.]+$ ]]; then host="${host//./-}.sslip.io"; fi
  setv SITE_ADDRESS "$host"; setv FRONTEND_ORIGIN "https://$host"
  echo "Site address: https://$host"
fi
setv POSTGRES_PASSWORD "$(openssl rand -hex 16)"
setv JWT_SECRET "$(rnd)"
setv PLATFORM_JWT_SECRET "$(rnd)"

C="docker compose -f deploy/docker-compose.prod.yml --env-file $ENVF"
$C build
$C up -d
echo "Waiting for backend..."
for i in $(seq 1 40); do
  if $C ps backend | grep -q "Up"; then sleep 3; break; fi; sleep 3
done
$C ps
echo "Open: $(grep '^FRONTEND_ORIGIN=' $ENVF | cut -d= -f2-)"
