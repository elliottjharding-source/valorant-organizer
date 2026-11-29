#!/bin/sh
# Daily backup of everything that matters (the ./data folder). Add to cron:  0 3 * * * /path/to/deploy/backup.sh
set -e
cd "$(dirname "$0")"
mkdir -p backups
tar czf "backups/oce-$(date +%Y%m%d-%H%M).tar.gz" data
ls -1t backups/oce-*.tar.gz | tail -n +15 | xargs -r rm --      # keep the newest 14
echo "backup ok"
