# Valorant Tournament Website

A website, nothing to install for organizers or players.

- **Public site** `/` — live bracket, live-now banner, matches & maps, teams, signup form
- **Organizer panel** `/admin/` — log in with the admin key: teams, bracket, party codes, schedule, live scores, map vetoes, signups inbox, Discord summaries
- **VCT-style OBS overlays** `/overlay.html?mode=scorebug|veto|stats` (add `&demo=1` to preview) — see Broadcast tab in the organizer panel

## Deploy (Render)
Render → New → Blueprint → pick this repo (uses `render.yaml`). Copy `ADMIN_KEY` from the service's Environment tab. Open `https://<your-service>.onrender.com/admin/` and log in.

Free tier note: the server's files reset when it sleeps/redeploys. Your organizer data is mirrored in your browser and restored automatically on your next login, but **signups are lost** — for a real event use a paid plan with a disk (add a `disk` mount at `/data` and env `DATA_DIR=/data`).

## Other hosts
Any Node 18+ host: `node server/server.js` with env `ADMIN_KEY`, `PORT`, `DATA_DIR` (persist it). Docker: `cd server && echo "ADMIN_KEY=long-secret" > .env && docker compose up -d`. Put HTTPS in front for public use.

Riot has no public API for custom-game live data, so live scores are entered by the organiser (● Go live → Update live score → Save final result).

## Players, stats, maps, broadcast
- **Signups are per player** (Riot ID, Discord, rank, role). Organizer: Players tab → accept → *Auto-balance teams* (snake draft by rank) or build teams by hand.
- **Stats:** open a match → *Player stats* (agent, K, D, A, ACS). Leaderboard + player profiles on the Stats tab and the public Players tab.
- **Maps:** art cards with pool toggle and pick/ban/played counts.
- **Broadcast tab:** connects to OBS (WebSocket, OBS 28+) from the browser on the OBS computer. *Go live* switches to your game scene and starts recording; ending the match stops recording and returns to the break scene. One click adds the three overlays and a Valorant game-capture source to OBS.
