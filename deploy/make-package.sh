#!/bin/sh
# Builds ../oce-tournament-maker-network-package.zip for the network administrator.
set -e
cd "$(dirname "$0")/.."
OUT=oce-tournament-maker-network-package
rm -rf "/tmp/$OUT"; mkdir -p "/tmp/$OUT/app"
cp -r server/public server/server.js server/discord.js server/veto.js server/tracker.js server/graphics.js server/promo.js server/package.json server/Dockerfile "/tmp/$OUT/app/"
cp deploy/README-NETWORK-ADMIN.md deploy/docker-compose.yml deploy/Caddyfile deploy/.env.example deploy/nginx.conf.example deploy/valorant-oce.service deploy/backup.sh deploy/restore.sh "/tmp/$OUT/"
cp README.md "/tmp/$OUT/README-APP.md"
cp deploy/CLAUDE.md "/tmp/$OUT/CLAUDE.md"
chmod +x "/tmp/$OUT/backup.sh" "/tmp/$OUT/restore.sh"
rm -f "$OUT.zip"; (cd /tmp && zip -qr "$OLDPWD/$OUT.zip" "$OUT")
echo "built $OUT.zip"
