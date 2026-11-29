# Valorant Tournament Organizer (local website)

One small Node server, no dependencies:
- **Organizer panel** → `http://localhost:3000/admin/` (teams, bracket, party codes, schedule, live scores, map vetoes, signups inbox, Discord summaries)
- **Public site** → `http://localhost:3000/` (live bracket, live-now banner, matches/maps, teams, signup form)
- **OBS overlay** → `http://localhost:3000/overlay.html?t=<tournamentId>`

## Run
Install Node.js (nodejs.org), then double-click **`start.bat`** (Windows) or **`start.command`** (Mac), or:

    node server/server.js

It opens the organizer panel and prints the addresses. Players on your Wi-Fi/LAN use the "Players on your network" address (allow Node through the firewall on private networks the first time).

## Data & security
- Everything is in `server/data/` (`organizer.json` = your tournaments, `data.json` = published site + signups, `backups/` = daily copies, last 14). Back this folder up.
- The organizer panel opens without a login **only from the computer running the server**. Other devices need the admin key (printed on start, stored in `server/data/key.txt`, or set `ADMIN_KEY`).
- Signups are rate-limited with a bot trap; contacts are never public; party codes are hidden unless you tick *Show party codes publicly*.

Env vars: `PORT` (3000), `HOST` (0.0.0.0; use 127.0.0.1 for this-computer-only), `DATA_DIR`, `ADMIN_KEY`, `NO_OPEN=1` (don't open the browser).

## Always-on / other hosting
- **Docker:** `cd server && echo "ADMIN_KEY=choose-a-long-secret" > .env && docker compose up -d` (data in `server/data`). Open `/admin/` and enter the key.
- **Internet access:** forward the port, or use a tunnel (Cloudflare Tunnel, Tailscale Funnel) with HTTPS. Tunneled requests always require the admin key.
- **Render:** `render.yaml` works, but the free tier loses data when it sleeps.

Riot has no public API for custom-game live data, so live scores are entered by the organiser (● Go live → Update live score → Save final result).
