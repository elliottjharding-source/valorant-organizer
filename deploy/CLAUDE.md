# Context for Claude (network administrator's assistant)

This folder is a deployment package for **Valorant OCE Tournament Maker**, a small Node.js web app (no database).
Your job: help the network administrator host it. Read `README-NETWORK-ADMIN.md` first; it is the source of truth.

## Facts you can rely on
- One process: `node server.js` in `app/`. Listens on `$PORT` (3000), bound to `$HOST`. State is JSON files in `$DATA_DIR` (`/data` in Docker). Health check: `GET /healthz` → `{"ok":true}`.
- Needs **no** inbound ports except 80/443 on the reverse proxy; the app port is never exposed publicly.
- Outbound HTTPS only to: `discord.com`, `valorant-api.com`, `media.valorant-api.com` (+ Let's Encrypt if using Caddy's automatic certificates). The app works without Discord/map images; they degrade gracefully.
- Live updates use Server-Sent Events (`/api/events`) → the proxy **must not buffer** responses.
- Config is entirely environment variables (see `.env.example`). Required: `ADMIN_KEY`. For Discord login redirects: `PUBLIC_URL` must equal the public https URL.
- The container runs as uid 1000, read-only root filesystem; `./data` must be writable by uid 1000.

## Rules
- Never print, log, commit or ask the user to paste `ADMIN_KEY`, `DISCORD_BOT_TOKEN` or `DISCORD_CLIENT_SECRET`. Generate `ADMIN_KEY` locally (`openssl rand -base64 24`) and tell the user where it is stored.
- Don't change application code to fit the network; adapt the proxy/firewall/compose files instead. If the app itself needs a change, tell the organizer.
- Verify before declaring done: `docker compose ps` healthy, `/healthz` returns ok over HTTPS, `/` and `/admin/` load, `/api/events` stays open (not buffered), a test signup works.

## Ready-to-paste prompt for the administrator
> Deploy this package on our server using `README-NETWORK-ADMIN.md`. Use the Docker + Caddy option unless I say we already run nginx. Our hostname is `<HOSTNAME>`. Create `.env` (generate the ADMIN_KEY and tell me where it's saved), create `data/` owned by uid 1000, start the stack, open the firewall for 80/443 only, set up the daily `backup.sh` cron, and finish by running the verification checklist from CLAUDE.md. Tell me exactly what you changed.
