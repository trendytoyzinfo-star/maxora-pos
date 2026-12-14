# Maxora POS — Live karne ke steps

## 1. Server banao (DigitalOcean)
- Droplet: Ubuntu 24.04, 4 GB RAM, region Bangalore. Login: SSH key (ya password).
- Cloud Firewall banao: sirf 22, 80, 443 allow. Droplet ko attach karo.
- Droplet ka IP note karo (maan lo 65.1.2.3).

## 2. Server me jao (PowerShell, kisi bhi folder me)
    ssh root@65.1.2.3

## 3. Ek baar setup (server par)
    git clone https://github.com/trendytoyzinfo-star/maxora-pos.git
(Private repo hai: GitHub username + Personal Access Token (read-only, repo) maangega.)
    cd maxora-pos
    bash deploy/server-setup.sh

## 4. Deploy (server par, ~10 min pehli baar)
    bash deploy/deploy.sh 65.1.2.3
Ye secrets khud bana deta hai (deploy/.env). Is file ko kabhi git me mat daalo.

## 5. Super Admin banao (server par)
    bash deploy/make-admin.sh tumhari@email.com 'NayaStrongPassword'
Fail ho to error mujhe bhejo.

## 6. Kholo
Browser: https://65-1-2-3.sslip.io  (Super Admin page ka path same jo local me hai).

## Update karna (code badalne par)
Apne PC par: git push. Server par:
    cd ~/maxora-pos && git pull && bash deploy/deploy.sh

## Backup (daily, 7 din)
    ( crontab -l 2>/dev/null; echo "30 2 * * * bash /root/maxora-pos/deploy/backup.sh >> /var/log/maxora-backup.log 2>&1" ) | crontab -
Turant test: `bash deploy/backup.sh`. Backups isi server par hain — DigitalOcean "Backups" ya kisi aur jagah bhi copy rakho.
Restore: `bash deploy/restore.sh /var/backups/maxora/db-....dump`

## Zaroori
- Real customers se pehle: deploy/.env me PLATFORM_REQUIRE_2FA=true, phir `bash deploy/deploy.sh`.
- Demo data / scripts/demo / install.sh --demo server par kabhi mat chalao.
- reset-data.mjs server par mat rakho (database mita deta hai).
- Domain milne par: SITE_ADDRESS aur FRONTEND_ORIGIN badlo, domain ka A record server IP par, phir deploy.sh.
