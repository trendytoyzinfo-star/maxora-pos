#!/usr/bin/env bash
# One-time server preparation (Ubuntu 22.04/24.04). Run as root: bash server-setup.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run as root"; exit 1; }

echo "== swap (2 GB) =="
if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q /swapfile /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== packages =="
apt-get update -y
apt-get install -y ca-certificates curl git ufw cron
if ! command -v docker >/dev/null; then curl -fsSL https://get.docker.com | sh; fi
systemctl enable --now docker cron

echo "== firewall (note: Docker bypasses ufw; ALSO set the provider cloud firewall: 22/80/443 only) =="
ufw allow 22/tcp; ufw allow 80/tcp; ufw allow 443/tcp
ufw --force enable
echo "Done. Next: clone the repo and run deploy/deploy.sh"
