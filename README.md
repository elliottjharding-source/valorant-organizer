# Valorant Tournament Organizer

Teams, seeded single-elim bracket (with byes), party codes, schedule, score reporting, and BO1/BO3/BO5 map ban/pick vetoes with side selection. Data saved locally; export/import JSON.

## Run
    npm install
    npm start

## Build installers
    npm run build:win   # .exe (installer + portable) — run on Windows
    npm run build:mac   # .dmg (Intel + Apple Silicon) — run on a Mac

Or push the repo to GitHub and run the **Build apps** workflow (`.github/workflows/build.yml`) — it builds both and uploads the artifacts.

## Website (live bracket + signups)
`server/` is a zero-dependency Node site: public bracket, live scores, matches/maps, teams, signup form.

    cd server && ADMIN_KEY=choose-a-secret npm start     # http://localhost:3000

Deploy free-ish: push repo to GitHub → Render → New → Blueprint (uses `render.yaml`); copy the generated `ADMIN_KEY` from the service's Environment tab. (Any Node host works; set `ADMIN_KEY` and persist `DATA_DIR`.)

In the app: **Settings → Website sync** → paste the site URL + admin key. Every change auto-pushes. In **Settings → Public page** enable *Signups open*. In **Teams → Fetch signups** to accept/reject. In a match, **● Go live** publishes the live score; **Save final result** ends it.

Note: Riot has no public API for custom-game live data, so live scores are entered by the organiser.
