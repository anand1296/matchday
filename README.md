# 🏟️ Matchday

**Run the whole tournament. Settle every tie.**

Matchday builds the draw, keeps the score and updates the table for **football, basketball, table tennis, badminton, chess, carrom, cricket** and any game you invent. Leagues, knockouts, groups + knockout and Swiss are all built in, with seeding, Davis Cup style team ties and four-board chess team matches.

It grew out of **Team Balancer**, which is still here: the original team balancer lives at `/balancer` and its algorithm now powers the "auto-balance" button on a tournament's roster.

> **Try it without a backend.** With no server running, Matchday falls back to *local mode*: everything is stored in your browser (and enforces the same rules as the real server). Run `npm install && npm run dev` and you have a working app.

---

## ✨ Features

### Tournaments
- **Seven built-in games**, each with its own rules, scoring and sensible defaults, plus **custom games** you define yourself (name, emoji, who plays, formats, scoring, rules).
- **Four formats**, mix and match per game:
  | Format | What it does |
  |---|---|
  | **League** | Everyone plays everyone (1 to 4 legs). Odd fields get byes. After it ends you choose: *table leader wins*, *one more round*, or *advance to knockouts* (top 2 / 4 / 8 → final / semi-finals / quarter-finals). |
  | **Knockout** | Single elimination with byes for non-powers of two, optional third-place match, and seeded brackets so the strongest meet late. |
  | **Groups + knockout** | Snake-drawn groups, round robin inside each, then cross-seeded knockouts (group winners meet runners-up; same-group clashes are avoided). |
  | **Swiss** | The chess standard. Configurable rounds, pairs by score, never repeats an opponent, gives the bye to someone who hasn't had one, balances colours, ranks ties by Buchholz. |
- **Seeding** (optional): none (random draw), by self-rating, or manual.
- **Singles, doubles or teams**, with team size limits per game.
- **Team ties**
  - *Rubbers* (table tennis, badminton, carrom): a Davis Cup style set of singles and doubles matches, up to 5, customizable (`4 singles + 1 doubles`, `2 + 1`, `3 + 2`…). First to a majority wins; remaining rubbers are optional dead rubbers.
  - *Boards* (chess): four boards, **colours alternate down the line** like the Olympiad and World Cup (White on board 1 means Black on board 2…). Board points decide the match; match points are 2 / 1 / 0.
- **Scores that fit the game**: goals/points, best-of-N games with real validation (win by 2, caps, deuce), or chess results (1-0, ½-½, 0-1). Walkovers and forfeits are supported, and knockout ties require a recorded tiebreak winner.
- **Easy progress updates**: tap a match, enter the score, save. Standings, brackets and "what's next" actions update instantly. Results can be corrected or cleared, and later rounds are protected from edits that would break them.

### People
- **Join and withdraw before a deadline.** Players self-register; the organiser can add guests, edit, move, rename teams, auto-balance and remove anyone.
- **When and where.** Give a tournament a day, start and end time (or several days) and a venue. They show on the tournament page, its card in the list and the overview, in each viewer's time zone, with **Add to calendar** (.ics for Apple Calendar and Outlook, or Google Calendar). Registration must close by the start; if you haven't set the deadline yourself, it moves to an hour before.
- **Guided for organisers.** A "Next steps" checklist on the tournament page says what to do now (invite, make pairs or teams, draw, enter results, share) with the button for it, and why the draw isn't possible yet when it isn't.
- **Easy for players.** Joining doubles is one tap ("Find me a partner"); "I'm bringing a partner" starts a pair without needing a name, and "Join a friend's pair" lists pairs with their members. Once in, players see who they're playing with (or that they're waiting for a partner), what happens next, and after the draw their next match and record.
- **Pair by hand.** Each waiting player has a "Pair with…" menu (other waiting players and pairs with space); in team tournaments "Place in…" can start a new team.
- **Invite players.** One button shares the tournament: on phones it opens the share sheet (WhatsApp, Messages…) with a ready message (name, time, venue, sign-up deadline) and the link; on computers it copies the same.
- **Add registered players.** Organisers search people by name or username and add several at once. They're linked to their accounts, so the tournament shows up for them, and their rating (and cricket role, batting and bowling) comes from their profile.
- **Role-aware team balancing.** Choose a number of teams and auto-balance: for cricket, keepers, bowlers, all-rounders and batsmen are spread evenly first, then batting, bowling and overall strength are evened out (a swap search over several restarts; 20 players into 4 teams usually lands within 0.2 of each other's average). Each team shows its average, skill averages and role mix, with an "evenly matched" verdict, and **Rebalance all teams** reshuffles everyone into the existing teams.
- **Organisers** (the creator plus co-organisers) are the only ones who change scores. Everyone else gets a read-only view of rules, draw, fixtures and standings, with their own matches highlighted.
- **Registration** needs **name, username, password and date of birth**. Email and phone are optional. Nothing else is collected and nothing is used for anything other than running tournaments.
- **Per-sport self-ratings** (1 to 10) that feed seeding and team balancing. Cricket adds a **specialization** (batsman, bowler, all-rounder, wicket-keeper) and **per-skill ratings** (batting, bowling).
- **Sign in with username + password.** Passwords are stored as salted PBKDF2-SHA256 hashes. The date of birth only tells people apart; it is not a credential. See [the decision](docs/DECISIONS.md#adr-3-username--date-of-birth-sign-in).

### Experience
Responsive, keyboard-friendly, with Escape-to-close dialogs, live score validation, clean, shareable URLs (`/t/k3m9xq`) with per-page tab titles and a refresh button for spectators.

---

## 🧱 Tech architecture

```
┌────────────────────────── Browser (React 19 + TypeScript + Vite + Tailwind v4) ──────────────────────────┐
│  features/*  UI: wizard, tournament page (tabs), scoring dialog, accounts, sports                         │
│  state/*     tiny stores + React 19 `use()` data cache, hash router                                       │
│  platform/*  Api interface ──┬── localApi.ts  (localStorage, same rules)   ← demo mode / tests           │
│                              └── httpApi.ts   (fetch → /api)               ← real server                  │
│  engine/*    PURE TypeScript: draws, scoring, standings, Swiss, brackets, lifecycle (no React, no DOM)   │
│  catalog/sports.json   one file describing every built-in game ─────────────┐                             │
└─────────────────────────────────────────────────────────────────────────────│─────────────────────────────┘
                                                                              │ go:embed
┌──────────────── Go API (Vercel serverless function, or a plain binary / Docker) ───────────────┐           │
│  net/http ServeMux · middleware: recover → headers → access log → CSRF → session               │ ◄─────────┘
│  auth: hashed session tokens (SHA-256), __Host- cookie, per-address and per-user rate limits   │
│  rules: permissions, deadlines, capacity, optimistic revisions (409 on conflict)               │
└───────────────────────────────────────────────┬────────────────────────────────────────────────┘
                                                │ database/sql + lib/pq
                                     PostgreSQL (Neon in production)
              users · sessions · custom_sports · tournaments · tournament_admins · players · entries · entry_players · matches
```

**The key idea:** the tournament engine is written once, in TypeScript, and is authoritative. The browser computes draws and results; the server stores them, authorises who may write, enforces deadlines and detects concurrent edits (every tournament has a `revision`; a stale write gets `409 conflict`). That keeps game logic in one tested place, makes the UI instant, and lets local mode and the real server share a contract. See [docs/DECISIONS.md](docs/DECISIONS.md).

| Layer | Choice |
|---|---|
| UI | React 19, TypeScript (strict), Tailwind CSS v4, framer-motion, react-hook-form |
| Domain engine | Plain TypeScript modules in `src/engine`, tested with Node's built-in runner |
| API | Go 1.24, standard library router, `database/sql` + `lib/pq` |
| Database | PostgreSQL 16 (Neon in production), embedded SQL migrations under an advisory lock |
| Hosting | Vercel (static app + Go function), or Docker / `docker compose` |
| Tests | Node test runner (engines + local API), Go tests (unit + Postgres integration), Playwright (both use cases in a real browser) |
| CI | GitHub Actions: web, Go + Postgres service, end-to-end |

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/SPEC.md](docs/SPEC.md) (API and rules) · [docs/DECISIONS.md](docs/DECISIONS.md).

---

## 🚀 Getting started

**Just the app (local mode):**
```bash
npm install
npm run dev          # http://localhost:5173, data stays in your browser
```

**With the real backend (Go + Postgres):**
```bash
docker compose up --build        # app + Postgres on http://localhost:8080
# or, using your own Postgres:
cp .env.example .env             # set DATABASE_URL
go mod tidy                      # first time only: writes go.sum
npm run build:web                # the API serves ./dist when it exists
npm run dev:api                  # app + API on http://localhost:8080
```
The web app probes `/api/health` on start; if a Matchday server answers it uses it, otherwise it runs in local mode.

**Deploy to Vercel:** import the repo, set `DATABASE_URL` (a Neon connection string) in the project settings, and push to `main`. `vercel.json` rewrites `/api/*` to the Go function and sets the security headers.

### Commands
| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run check` | typecheck + lint + engine tests |
| `npm test` | engine and local-API tests (Node 22+) |
| `npm run test:e2e` | Playwright: both use cases in Chromium |
| `npm run test:go` | Go tests (set `TEST_DATABASE_URL` for the Postgres integration tests) |
| `npm run build:web` | production web build into `dist/` |

---

## ✅ The two headline use cases (covered by `e2e/`)

1. **Table tennis team event**: create it, choose *Teams* and a Davis Cup style tie (e.g. 2 singles + 1 doubles), pick knockout or league, set a deadline; players join before it closes while the organiser adds, edits and removes players; the organiser enters scores, players only watch rules, draw and standings.
2. **Chess**: individual or team (4 boards, alternating colours), Swiss by default with a configurable round count; players join and withdraw before the deadline; the organiser enters results; players follow pairings and standings.

---

## 📁 Project layout

```
catalog/sports.json        every built-in game (single source for web and Go)
src/engine/                pure tournament logic
src/platform/              Api interface, local + HTTP implementations
src/features/              screens (tournaments, account, sports, home, balancer)
backend/{store,server,auth}   Go persistence, HTTP API, tokens
api/index.go               Vercel entry point
cmd/server/main.go         standalone server
e2e/                       Playwright specs
docs/                      SPEC, ARCHITECTURE, DECISIONS
```

## 🔐 Privacy

Required to register: **name, username, password, date of birth.** Optional: email, phone. Used only to sign you in and to let organisers see who is playing. No analytics, no tracking, no ads, no third-party scripts. You can delete your account at any time from your profile.

## Phones and dark mode

Layouts are responsive (checked at 360-390px wide with no sideways scrolling). Dark mode follows the device by default; the **Auto / Light / Dark** button in the header overrides it and is remembered in the browser.

## Demo videos

`npm run demo:record` films a short walkthrough (sign up → create a Swiss chess tournament → score three rounds → standings → dark mode → People page) at desktop and phone sizes against a local build, and writes `demo-output/Matchday demo desktop.mp4` and `…phone.mp4`. Needs ffmpeg. Re-run it after UI changes.

## Roles

Only the super admin (`SUPERADMIN_USERNAME`) and admins can create tournaments; everyone else can join and view. The super admin manages people from the **People** page: add a person, reset anyone's password (including their own), rename a username, grant or revoke admin, or delete an account. A "Super admin" or "Admin" badge next to your name in the header shows your role. If the server can't be reached, the app now says so and offers a retry instead of quietly switching to browser-only demo mode.

## License

[MIT](LICENSE) © 2026 Anand
