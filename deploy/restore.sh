#!/bin/sh
# Restore a backup:  ./restore.sh backups/oce-YYYYMMDD-HHMM.tar.gz
set -e
[ -f "$1" ] || { echo "usage: $0 <backup.tar.gz>"; exit 1; }
cd "$(dirname "$0")"
docker compose down
mv data "data.before-restore.$(date +%s)" 2>/dev/null || true
tar xzf "$1"
docker compose up -d
echo "restored"
