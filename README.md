# Valorant Tournament Organizer

Desktop app (Windows/Mac) + public tournament website.

**App:** teams, seeded bracket with byes, party codes, schedule, live scores, BO1/BO3/BO5 map vetoes, signups inbox, Discord-ready match summaries. Data is saved to a file in the app's data folder with a daily backup (last 14 kept).

**Website:** live bracket, live-now banner, matches/maps, teams, signup form, OBS overlay (`/overlay.html?t=<tournamentId>`).

## Run the app
    npm install
    npm start

Build installers: `npm run build:win` / `npm run build:mac`, or run the **Build apps** workflow on GitHub (artifacts at the bottom of the run).

## Host the site on your own network
**Easiest — inside the app:** Settings → **Host on my network** → Start hosting. The app shows URLs like `http://192.168.1.20:3000` for players on your Wi-Fi/LAN. Tick *Start hosting automatically* to have it on whenever the app is open. Allow the firewall prompt on private networks the first time. Signups and data live on that computer (Settings → Open data folder).

**Standalone server (always-on PC / Raspberry Pi / NAS):**

    cd server
    ADMIN_KEY=your-secret-key node server.js        # Windows: start.bat   Mac/Linux: ./start.sh

**Docker:**

    cd server
    echo "ADMIN_KEY=your-secret-key" > .env
    docker compose up -d

Then in the app: Settings → *Or use an online server* → enter the server URL (`http://<server-ip>:3000`) and the key. Data is stored in `server/data/`.

Env vars: `ADMIN_KEY` (required, 8+ chars), `PORT` (3000), `HOST` (0.0.0.0), `DATA_DIR`.

**From the internet:** forward the port on your router, or use a tunnel (Cloudflare Tunnel, Tailscale Funnel) and put HTTPS in front. Render also works via `render.yaml` (free tier loses data when it sleeps; use a paid plan + disk for real events).

## Notes
- Riot offers no public API for custom-game live data, so live scores are entered by the organiser (● Go live → Update live score → Save final result).
- Signups are rate-limited, honeypot-protected, and names/contacts are never shown publicly. Party codes are hidden unless you tick *Show party codes publicly*.
