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
- **Signups are per player** (Riot ID, Discord, rank, role, optional party name). Friends enter the same party name to stay together (duo, trio, 4-stack, full team; max 5).
- **Team maker** (Players tab): keeps parties together, fills teams to 5 (4+1, 3+2, 2+2+1…), tops up existing short teams, balances solos by rank, previews before applying.
- **Stats:** open a match → *Player stats* (agent, K, D, A, ACS). Leaderboard + player profiles on the Stats tab and the public Players tab.
- **Maps:** art cards with pool toggle and pick/ban/played counts.
- **On-air controller:** one browser source (`mode=program`) shows every graphic — starting soon (countdown), matchup, lineups, map veto, scorebug (round score, series pips, ATK/DEF), player stats, player spotlight, match summary with MVP, bracket, up next, BRB, thanks — plus casters and a ticker. *Auto* follows the match. Team logos/colours in the Teams tab.
- **Broadcast tab:** connects to OBS (WebSocket, OBS 28+) from the browser on the OBS computer. *Go live* switches to your game scene and starts recording; ending the match stops recording and returns to the break scene. One click adds the three overlays and a Valorant game-capture source to OBS.
