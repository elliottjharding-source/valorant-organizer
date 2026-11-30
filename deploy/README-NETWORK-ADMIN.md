# Valorant OCE Tournament Maker — hosting guide for the network administrator

A small website (Node.js, no database server) that runs Valorant tournaments for the OCE community:
public bracket and signups, an organizer panel at `/admin/`, a Discord bot, and broadcast overlays.
It is one container, listens on one port, and stores everything in one folder.

## 1. What it needs
| | |
|---|---|
| Server | Any Linux host with Docker + Docker Compose v2 (or Node 18+ for the no-Docker option). 1 vCPU, 512 MB RAM, 1 GB disk is plenty. |
| DNS | One name, e.g. `tournaments.yourclub.org`, pointing at the server's public IP. |
| Inbound | **TCP 80 and 443** from the internet to the server (80 is only used for the certificate and redirect). |
| Outbound (HTTPS/443) | `discord.com` (Discord bot/login), `valorant-api.com` and `media.valorant-api.com` (official map artwork), `api.henrikdev.xyz` (optional: player rank lookup, only if `HENRIK_API_KEY` is set), `acme-v02.api.letsencrypt.org` (certificates). If egress is filtered, allow only these. |
| Not needed | No database, no SMTP, no inbound ports other than 80/443. The app itself is never exposed directly — only the proxy is. |

## 2. Install (Docker — recommended, ~10 minutes)
```bash
unzip oce-tournament-maker-network-package.zip && cd oce-tournament-maker-network-package
cp .env.example .env
nano .env                       # set SITE_ADDRESS, PUBLIC_URL and ADMIN_KEY (generate: openssl rand -base64 24)
mkdir -p data && chown 1000:1000 data     # the container runs as an unprivileged user
docker compose up -d --build
docker compose ps               # both services should be "running" / app "healthy"
curl -s https://tournaments.yourclub.org/healthz        # -> {"ok":true}
```
Internal-only (no public HTTPS)? Set `SITE_ADDRESS=:80` and `PUBLIC_URL=http://hostname` — then HTTPS and the Discord login redirect will not work.

**Already run nginx?** Skip the `caddy` service and use `nginx.conf.example` (proxy to `127.0.0.1:3000`; buffering must be off for live updates). **No Docker?** Use `valorant-oce.service` (systemd). 

## 3. Hand-over
Give the organizer: the site URL and the `ADMIN_KEY` — **through a password manager or another secure channel, not email/chat**. They log in at `https://<site>/admin/`. Nothing else is needed from you.

## 4. Operations
- **Data:** everything is in `./data` (tournaments, signups, Discord links, daily backups of the organizer data in `data/backups`). **Back this folder up** — `./backup.sh` makes a dated tarball and keeps 14; run it from cron (`0 3 * * *`). Restore with `./restore.sh <file>`.
- **Update:** replace the `app/` folder with the new version, then `docker compose up -d --build`. Data is untouched.
- **Logs:** `docker compose logs -f app`. **Health:** `GET /healthz`.
- **Restart:** `docker compose restart app` (the containers also restart automatically).
- **Rotate the admin key:** edit `.env`, then `docker compose up -d`. Anyone logged in must log in again with the new key.

## 5. Security & privacy notes
- Organizer access is a single secret key (`ADMIN_KEY`). Failed attempts are rate-limited. Use a long random value and HTTPS.
- Personal data stored: players' Riot IDs, Discord usernames/IDs (if they verified with Discord), ranks, free-text notes. **Discord contact details are never shown publicly.** There are no passwords or payment details.
- Discord secrets (`DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_SECRET`) live only in `.env` on the server. If one leaks, reset it in the Discord Developer Portal and update `.env`.
- The container is read-only, non-root, with all Linux capabilities dropped and `no-new-privileges`.
- Public pages send security headers (CSP, nosniff, no-referrer). Signup forms are rate-limited and have a bot trap.
- Anything that appears on the public pages is intended to be public (team names, Riot IDs of confirmed players, results).

## 6. Troubleshooting
| Symptom | Likely cause |
|---|---|
| Site not reachable over HTTPS | DNS not pointing here yet, or ports 80/443 blocked; check `docker compose logs caddy`. |
| `/admin/` says wrong key | `.env` ADMIN_KEY differs from what was given; restart after editing `.env`. |
| App container restarting, "permission denied" in logs | `data/` not owned by uid 1000 → `chown 1000:1000 data`. |
| Live scores update only every ~minute | Proxy is buffering — Caddy config here already disables it; nginx needs `proxy_buffering off`. |
| Discord verify says "invalid redirect" | `PUBLIC_URL` does not exactly match the redirect added in the Discord Developer Portal (`<PUBLIC_URL>/auth/discord/callback`). |
| Map pictures missing | Outbound HTTPS to `valorant-api.com` / `media.valorant-api.com` is blocked. The site still works (gradients are shown instead). |

## 7. Files in this package
```
README-NETWORK-ADMIN.md   this guide
CLAUDE.md                 context + ready-made prompt if you use Claude to do the deployment
docker-compose.yml        app + Caddy (HTTPS) stack
Caddyfile                 reverse proxy config
.env.example              settings template (copy to .env)
nginx.conf.example        alternative to Caddy
valorant-oce.service      systemd unit for the no-Docker option
backup.sh / restore.sh    data backup and restore
app/                      the application (server.js, public/, Dockerfile …)
```
Source of truth and changes: the organizer's repository. No outbound calls are made except those listed in section 1.
