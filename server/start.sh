#!/bin/sh
cd "$(dirname "$0")"
[ -z "$ADMIN_KEY" ] && printf "Choose an admin key (8+ chars): " && read ADMIN_KEY && export ADMIN_KEY
exec node server.js
