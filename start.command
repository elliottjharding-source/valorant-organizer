#!/bin/sh
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js is required. Install it from https://nodejs.org then run this again."; exit 1; }
exec node server/server.js
