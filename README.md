# Valorant OCE Tournament Maker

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

## Discord bot
Organizer panel → **Discord** tab has the full checklist and the URLs to paste into the Discord Developer Portal.
- **Verify with Discord** on the signup form (OAuth2): proves identity, adds the player to your server, gives the Verified role. Optionally *require* it.
- Slash commands over HTTP interactions (no always-on bot process): `/verify`, `/invite`, `/team` (roster, next match, party code — only visible to that player).
- **Create team roles & channels**: a role + private text and voice channel per team; verified players get their team role.
- Invite link on the public site.

Env vars (server only, never commit them): `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID`, `DISCORD_PUBLIC_KEY` (slash commands), optional `DISCORD_VERIFIED_ROLE_ID`, `DISCORD_INVITE_CHANNEL_ID`, `PUBLIC_URL`.
Note: Discord needs slash-command replies within 3 seconds; a sleeping free Render instance can miss the first one.

## Demo
Sidebar → **Load demo tournament** creates 8 teams, results, a live match, vetoes and stats to try everything.

## Team map veto (captains vote)
Match modal → **Open team veto page**. Each captain gets a private link (`/veto.html?m=<match>&k=<token>`); a public link lets everyone watch live. The server enforces turn order (ban/pick/side), rejects out-of-turn or view-only requests, auto-fills the decider, and publishes the result to the bracket, overlays and public site. The organiser panel mirrors the finished veto into the match.

### Discord + map veto
Teams tab → set each team's **Captain** (a Discord-verified player). Match → *Open team veto page* → **Send to Discord**: captains get their private link by DM (with buttons), the public link is posted in your server channel (`DISCORD_ANNOUNCE_CHANNEL_ID`, else the invite channel, else the first text channel), and the final maps/sides are posted when the veto completes. Captains with closed DMs are reported so you can send their link by hand. Tick the Discord tab option to do this automatically on open.

## Autopilot
Organizer panel → **Autopilot** → turn on. It runs the whole event: accepts signups, makes teams at a time or when full, picks captains, generates the bracket (seeded by average rank), schedules matches, opens each captain map veto before its match, DMs/announces on Discord, goes live (and starts OBS) when the captains share the party code, accepts the result when both captains report the same score, announces winners and the champion. Score disagreements and unreachable captains show up under "Needs you".
It runs while the organizer panel is open (e.g. on the stream PC), checking every 10 seconds. Not automatable: creating the Valorant lobby (captain pastes the party code), the in-game observer, player K/D/A stats, per-round live score.

## Discord server template
Discord tab → **Build my server** creates: roles *Organizer, Caster, Captain, Verified*; categories 📌 INFO (welcome-and-rules, announcements, how-to-join), 🏆 TOURNAMENT (match-links, results), 💬 COMMUNITY (general, find-a-team, support), 🔊 VOICE (Lobby, Watch party), 🔒 STAFF (staff, disputes; Organizer-only). Optional gate: only Verified members see the community channels. It posts the rules and a how-to-join message with verify buttons, and the site uses the new Verified/announcement channels automatically. **Create template link** then makes a reusable `discord.new/…` link. Safe to re-run — it only adds what's missing.

## OCE time zones, tests, player extras
- Every tournament has a **time zone** (Settings, default Australia/Sydney — AEST/AEDT). All match times are stored as wall-clock times in that zone and shown with the zone name; viewers in other zones also see "your time". Countdowns, autopilot scheduling and overlays all use it (daylight saving handled).
- Public site: **Find my team** (type your Riot ID → team, next match, opponent, time, veto link) and **Add to calendar** (.ics) on every scheduled match.
- Tests: `npm test` (Node's built-in runner, no installs) — signups/party cap, veto turn rules, party code + agreeing/disputed results, auth, sanitising, backups, time zones.

## Formats: single elimination, double elimination, round robin
Choose the format when creating a tournament (or in Settings before generating the bracket).
- **Double elimination** — winners bracket, losers bracket, grand final with an automatic bracket reset (the reset match only appears if the losers-bracket team wins the grand final). Byes flow through both brackets, so any team count from 3 to 64+ works.
- **Round robin** — everyone plays everyone; live standings table (wins, then score difference); the leader is champion once all matches are played.
- **Seeding** — by average rank, team-list order, or random.
- **Forfeit** — record a walkover from the match panel.
The same engine (`server/public/vt.js`) drives the organizer panel, public site, overlays and autopilot, and is covered by `npm test` (hundreds of randomised tournaments).

## Data safety (persistent storage)
All server state lives in `DATA_DIR` (tournaments, signups, Discord links, daily backups). The organizer panel checks this on load and shows a warning if `DATA_DIR` is on the container's temporary filesystem (it compares the disk the folder is on with the root disk; `GET /api/admin/storage` returns the details).
- **Render free plan: no persistent disk** — everything in `DATA_DIR` is wiped on every deploy and whenever the free instance spins down/restarts. Your organizer data is mirrored in the organizer's browser and restored on the next login, but **signups are not**.
- **Fix (already applied in `render.yaml`):** the service uses the `starter` plan with a 1 GB Disk mounted at `/data` and `DATA_DIR=/data`. After syncing the Blueprint, the organizer panel's temporary-storage warning disappears. Or self-host with the Docker package (`deploy/`), where `./data` is a volume.
- **Saving:** the organizer panel writes to the server only when something changed, one request at a time, retries with backoff, shows ✓ Saved in the corner, and never writes if its first read of the server failed.

## Player pages, check-in, waitlist and more
- **Personal page** (`/me.html?k=…`): every signup gets a private link (shown after signing up, remembered on that device as **My page**). It shows status (pending / waitlist / confirmed), a **Check me in** button while check-in is open, the player's team and roster, and their matches with times, veto link and calendar files.
- **Check-in:** set a window in Settings → *Check-in & waitlist*. Autopilot (tick *Run check-in*) removes players who didn't check in when it closes and promotes checked-in waitlisted players into the freed spots.
- **Waitlist:** when signups are full, extra players are added to a waitlist (up to 20 extra) instead of being turned away; they're only promoted if they check in. Switch it off in Settings.
- **Info tab:** rules, prizes, sponsors and news posts (posting news also announces it in Discord when connected). The latest news shows in the hero and the overlay ticker.
- **Team logos:** upload an image per team in the Teams tab (resized to 192 px and served from `/api/logo/…`), or paste a URL.
- **CSV:** export players and results; import players from a CSV (Riot ID, Discord, Rank, Role, Party).
- **Awards:** top fragger, highest ACS, best K/D, most assists, most wins (from entered match stats) on the Players tab and in the organizer panel.
- **Link previews:** the public link shows the tournament name and description when shared in Discord and other apps.

## Player tracker info & rank verification
- **tracker.gg links:** every player has a "tracker.gg ↗" link (admin Players tab, public team cards and player profiles). No key needed.
- **Rank check:** tracker.gg has no public API for third-party apps (its Valorant data comes from Riot's own API, which needs an approved production key), so rank lookup goes through the community **HenrikDev API**. Get a free *Basic* key from their Discord (docs.henrikdev.xyz) and set it on the server as `HENRIK_API_KEY`. Then Players tab → **🔎 Check ranks** (rate-limited, results cached 1 h) fills each player's *verified* rank, current/peak tier, level and region. A ⚠ shows when the verified rank differs from what the player claimed; **Use verified ranks** overwrites the claimed ones. Verified ranks are used for team balancing, seeding and the public pages. This is an unofficial API: it can change or be rate-limited, and the app keeps working without it.

## More features
- **Captain stats**: after a veto, captains can enter their players' agent/K/D/A/ACS on their veto link (never overwrites organiser-entered stats).
- **Schedule tab + calendar feed**: `/calendar.ics?t=<tournament id>` (also `webcal://`) keeps every match in players' calendars up to date.
- **Version history**: Settings → Version history. Snapshots every ≥5 minutes (newest 60 kept); restoring snapshots the current data first.
- **Duplicate / archive**: Settings → Duplicate this tournament; tick "Archived" to move it to "Past tournaments" on the public site.
- **Player cards**: players can pick their real in-game player card (catalogue from valorant-api.com, no key) when signing up; with a HenrikDev key the lookup also detects it. `/card.html?t=<tournament>&p=<player id>` draws a downloadable PNG card with that art, and it appears on player profiles.
- **Stream + VOD links**: a stream link adds a "Watch live" button; each match can have a VOD link shown on the Schedule tab.
- **Discord tickets**: `/ticket` or the "Open a ticket" panel button opens a modal, then a private channel (opener + Organizer role + bot) under a `🎫 TICKETS` category. Organisers can Claim; the owner or an organiser can Close, which saves a transcript (Discord tab → Support tickets) and deletes the channel. Max 2 open per person. Post the panel from the Discord tab, and re-register slash commands once to add `/ticket`. Optional env `DISCORD_STAFF_ROLE_ID` if you did not use "Build my server".
- **Promo kit**: Settings → Promote (or `/promo.html?t=<tournament id>`) makes downloadable square, banner and story images plus a copy-paste caption with your dates, format, prizes and signup link.
- **Win condition + loadouts overlay**: scene `wincon` ("Win condition + loadouts" in Broadcast). Shows the round score, rounds each team needs to take the map (first to 13, win by 2 in overtime, MAP POINT), maps needed in the series, plus every player's gun and armor. Guns/armor are entered per match in Matches → the match panel → Loadouts (Valorant gives no live feed to read them from); "Clear all" resets for a new round.
- **Pick'em**: a public tab where visitors predict each match winner (name + browser token, no login). Picks lock when a match starts, 1 point per correct pick, live leaderboard. Stored in `data.json` under `pickem`.
- **Swiss format**: pick "Swiss" as the format. Round 1 pairs by seed; each next round appears automatically once every match is done and pairs teams on similar records with no rematches. Odd team counts give the lowest-ranked team a bye (never twice if avoidable). Default rounds = ceil(log2 teams), editable in Settings. Standings tiebreak: wins, Buchholz (opponents' wins), then map/round difference; the top team after the last round is champion.
- **Team pages**: click a team (Teams tab or standings) for a popup with roster, record, standing, win rate, next match and results.
- **Hall of Fame**: once any tournament has a champion, a "🏆 Hall of Fame" tab lists every past champion (roster + top awards) with a link to that tournament.
- **Map pictures bundled**: the 13 standard maps ship with the site (`server/public/maps/`), so map art always loads (no hotlinking); newer maps are still picked up from valorant-api.com.
- **Graphics API**: public, CORS-enabled JSON for overlays and graphics tools: `/api/graphics` (index), `/tournament`, `/live`, `/match/{id}`, `/standings`, `/bracket`, `/schedule`, `/player/{id}`, `/maps`, all with absolute image URLs (map art, player cards, logos). Docs page: `/graphics-api.html`.
- **Overlay art (made in Canva)**: full-screen scenes use `/art/bg-main.jpg` (starting soon, BRB, bracket, standings…) and `/art/bg-versus.jpg` (matchup, lineups, result). Swap those two 1920×1080 files to re-skin every scene.
- **Agent portraits**: every agent (incl. Hush and Miks) ships as `server/public/agents/<name>.png` and appears in the overlays wherever an agent is named (stats tables, player spotlight, lineups, MVP bar, win-condition rows) and in the graphics API (`agentImage`).
- **Overlay design v2**: Barlow Condensed type (bundled), glass panels with cut corners, team-colour glows, four Canva backgrounds (`/art/bg-main`, `bg-versus`, `bg-brb`, `bg-gold` .jpg: intermission and champion screens get their own). All styling lives in `server/public/overlay-v2.css` on top of `overlay.html`.
- **Discord reminders**: every minute the server checks for matches starting within 15 minutes and posts one reminder in the announce channel (team roles pinged, Discord live timestamp) and DMs both captains. Captains also get the server-wide Captain role when teams are set up. Discord tab → "Post pick'em leaderboard" posts the top 10.
- **Overlay extras**: Settings/Broadcast now has overlay theme + brand colours (apply to every scene), a "Lower third" scene (name + role), a rotating sponsor strip (uses the sponsors list; shows in program/auto mode), sound cues (whoosh on scene change, ding on a score change; tick "Control audio via OBS" and the Sound cues box, or add `&sound=1`), and an economy readout (credits per team) in the win-condition scene. The Canva-made backgrounds are used for the overlay; code-drawn alternatives are in `tools/code-drawn/` (run `python3 tools/make-backgrounds.py`).
- **Season leaderboard** tab (all tournaments combined, ranked by ACS), **match recap images** (`/recap.html?t=&m=`, wide + square PNG, "Share recap" on finished matches), **prizes & payouts tracker** (Settings; shown on the Info tab), **browser notifications** 10 minutes before matches (while the tab is open), **CSV exports** (standings, player stats), **highlights** (mark a timestamp per match, export .txt) and a phone-friendly admin layout.
- **Substitutes**: captains send a substitute request from their veto page (who is out, new Riot ID); organisers approve it in Players → "Substitute requests" (new player joins the team, the old one is unassigned). **Profile edits**: players change role, main agent and rank-proof link on their personal page; the admin panel picks changes up automatically.
- **Groups + playoffs format**: pick "Groups + playoffs" (needs 4+ teams). Teams are snake-seeded into 2–4 groups (set in Settings), each group plays a round robin, and when every group match is done the top two of each group fill a single-elimination playoff bracket automatically (byes when the bracket isn't full). Group tables show on the site, admin and overlay.
- **Import stats from a finished game** (needs `HENRIK_API_KEY`): open a match in the admin Matches tab → "⬇ Import stats from Valorant". It finds recent custom games for Team A's players, you pick the right one, and K/D/A, agent, ACS (score ÷ rounds), the map and the round score fill in for every player matched by Riot ID. Riot has no feed for games still in progress, so this works once the game has ended. Player cards come in through the rank lookup (🔎 / Look up all).
- **Discord upgrades**: fancy small-caps channel names; every finished match is posted automatically as an embed (score, winner colour, MVP, map art, Recap + Bracket buttons; never twice, and results that already existed are not re-announced the first time); a **live board** message in the match-links channel that edits itself with live scores (created when the first match goes live); reminders as embeds; new slash commands `/schedule`, `/standings`, `/results` (public) and `/stats` (private). Re-register slash commands once to add them. Set `PUBLIC_URL` on Render so the buttons and map art use your real address.
- **Embeds everywhere + duplicate cleanup**: every bot message (rules, how-to-join, announcements, veto, party codes, DMs, ticket replies, slash-command answers) is a styled embed. The server builder now matches existing channels by name in any style (plain, emoji or small-caps) even if the bot's saved IDs are lost (which happens when the host wipes its disk on redeploy), so Build no longer creates copies. Discord tab → "Find & remove duplicate channels" lists extra copies of the bot's own channels, asks first, keeps the one in use (or the oldest) and never touches channels you made yourself.
- **Channel guide cards**: "Build my server" (and Rebuild) posts a pinned "what to do here" card in every text channel (announcements, match-links, results, general, find-a-team, support with an Open-a-ticket button, staff-chat, disputes). Rules and how-to-join are already guides. Each team channel gets a welcome card when teams are set up, and tickets include a "What to do" box. Cards are never posted twice; run Build again on an existing server to add them.
- **Boosters lounge**: once your server has its first boost (Discord then creates the "Server Booster" role), run Build again and a boosters-only channel appears (hidden from everyone else, with a guide card). Before the first boost it is skipped.
- **Flashy Discord ad**: Admin → Discord tab → "📣 Post event ad" (or "+ @everyone") posts a big embed with the banner (`/art/ad-banner.png`, made from code, regenerate with `tools/ad-banner.html`), a live Discord countdown, signup count, prizes and Sign up / Watch live / Join Discord buttons. Copy-paste flashy posts for other servers are in `docs/DISCORD-PITCH.md`.
- **Launch checklist** (admin Overview): checks persistent storage, `PUBLIC_URL`, Discord, rank key, start date, rules, prizes, stream link, open signups, check-in and sponsors, with a Go button for each, and hides itself once everything is done. The public site footer carries Riot's standard community-event disclaimer.
- **QR codes + bracket image + better signup**: a "Scan to sign up" overlay scene (QR on screen), a QR on the promo images and in the Info tab (QR library vendored in `server/public/vendor/`, MIT), a downloadable **bracket image** (`/bracket-image.html`, works for every format), an optional "I accept the rules" tick at signup (Settings), and a "When can you play?" field shown to admins in the Players tab.
- **Discord promotion bot** (`server/promo.js`): automatic event ads at 7d/3d/1d/1h, signup milestones, a weekly digest, giveaways with a button and random winners, personal invite links with a recruiter leaderboard and Recruiter role, and crossposting to servers that follow your announcements channel. Daily cap, each ad once, never an automatic @everyone. Controls: admin Discord tab → "Promotion bot". Setup and the partner-network guide: `docs/DISCORD-NETWORK.md`.
