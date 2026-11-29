# Valorant Tournament Website

A website, nothing to install for organizers or players.

- **Public site** `/` — live bracket, live-now banner, matches & maps, teams, signup form
- **Organizer panel** `/admin/` — log in with the admin key: teams, bracket, party codes, schedule, live scores, map vetoes, signups inbox, Discord summaries
- **OBS overlay** `/overlay.html?t=<tournamentId>`

## Deploy (Render)
Render → New → Blueprint → pick this repo (uses `render.yaml`). Copy `ADMIN_KEY` from the service's Environment tab. Open `https://<your-service>.onrender.com/admin/` and log in.

Free tier note: the server's files reset when it sleeps/redeploys. Your organizer data is mirrored in your browser and restored automatically on your next login, but **signups are lost** — for a real event use a paid plan with a disk (add a `disk` mount at `/data` and env `DATA_DIR=/data`).

## Other hosts
Any Node 18+ host: `node server/server.js` with env `ADMIN_KEY`, `PORT`, `DATA_DIR` (persist it). Docker: `cd server && echo "ADMIN_KEY=long-secret" > .env && docker compose up -d`. Put HTTPS in front for public use.

Riot has no public API for custom-game live data, so live scores are entered by the organiser (● Go live → Update live score → Save final result).
