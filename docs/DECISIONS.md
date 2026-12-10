# Decisions

Short records of the choices that shape Matchday, with their trade-offs.

## ADR 1: The TypeScript engine is authoritative; the server persists

**Decision.** Draw generation, scoring and standings are implemented once, in TypeScript. The browser computes them; the Go server stores the results, authorises writers, enforces deadlines and rejects stale writes with a revision check.

**Why.** Tournament rules are the part most likely to have bugs and to change. Keeping one implementation, with a fast Node test suite, beats two implementations that must agree. It also makes the UI instant and lets the app run with no server at all.

**Trade-off.** The server trusts organisers to submit well-formed fixtures. Organisers are the only writers, so the worst case is an organiser corrupting their own tournament. The server still validates ids, sizes, statuses and relationships. If tournaments ever become competitive or monetised, port the engine to Go or run it server-side before accepting results.

## ADR 2: Local mode mirrors the server

**Decision.** `localApi.ts` implements the whole `Api` against `localStorage`, enforcing the same permissions, deadlines, capacity and revision rules as the server.

**Why.** It gives a working demo with no backend, lets Playwright run the real UI fast and deterministically, and gives the Go server an executable specification (`tests/localApi.test.ts`).

**Trade-off.** Local mode is one browser: "other people" are other accounts in the same browser. The app labels it "Demo mode".

## ADR 3: Username + date of birth sign-in

**Decision.** People register with name, username and date of birth, and sign in with username + date of birth. No password, no email required.

**Why.** It satisfies the brief (minimal data, nothing collected for other purposes, email and phone optional) and keeps sign-in effortless for a club night.

**Trade-off, stated plainly.** A date of birth is not a secret. Anyone who knows a person's username and birthday can sign in as them. Mitigations: sign-in is throttled per address and per username, session tokens are random and stored hashed, the session cookie is HttpOnly/SameSite (and `__Host-` over HTTPS), and for an ordinary player the worst an impostor can do is change their ratings, withdraw them from an open tournament or delete the account. For an organiser it is more: they could edit or delete that person's tournaments. Organiser accounts are therefore the weak point, so **if Matchday is used for anything higher-stakes, add a second factor (an optional password or passkey) for organisers.** The schema doesn't prevent it.

## ADR 4: One catalog file, shared

**Decision.** `catalog/sports.json` describes every built-in sport; the web app imports it and Go embeds it.

**Why.** Rating skills, specializations, formats and team sizes must agree on both sides. Custom sports are stored as full JSON definitions and are rendered by the browser.

## ADR 5: Matches are stored as documents

**Decision.** `matches.data` holds the engine's whole match object (with scores, rubbers, lineups) in `jsonb`, next to indexed `stage/round/idx/status` columns.

**Why.** Match shapes differ per sport and evolve (rubbers, boards, walkovers). Normalising them would mean a migration every time the engine learns something. Players and entries, which have stable shapes and real relationships (a player is in at most one team), *are* normalised.

## ADR 6: Optimistic concurrency with a per-tournament revision

**Decision.** Every write bumps `tournaments.revision`. Score updates must send the revision they saw; a mismatch returns `409 conflict` and the UI reloads the latest.

**Why.** Two co-organisers can score at the same time. Last-write-wins would silently drop a result. Row locks serialise writers; the revision tells the loser what happened.

## ADR 7: Clean URLs (History API), replacing hash routing

**Decision.** Routes are real paths (`/t/k3m9xq/fixtures`), using the History API. Every host serves `index.html` for non-API paths: a `vercel.json` rewrite, the Go `staticSite` fallback, and `vite preview`/dev by default. Plain `<a href="/...">` links are handled client-side by one document-level click listener, which leaves new-tab and modified clicks, downloads, other origins and `/api` alone.

**Why.** Clean URLs are what people expect from a professional app, read better when shared, and let each page have its own tab title. The original reason for hash routing (no server rewrite rules) no longer applies now that we deploy with a rewrite.

**Compatibility.** Old `/#/...` links are rewritten to the clean path on load (`history.replaceState`), so anything shared before still works.

## ADR: Only admins create tournaments

Roles are `user`, `admin`, `superadmin`. Only admins and the superadmin create tournaments; everyone else can join and follow them. The superadmin is the account whose username matches `SUPERADMIN_USERNAME` (promoted on sign-up or sign-in) and cannot be changed through the API. The superadmin grants or revokes admin from the People page (`GET /people`, `PUT /people/{id}/role`). In local demo mode the first account is the superadmin. Per-tournament co-admins are unchanged.

## ADR 3, amended: passwords replace date of birth

**Decision.** Sign-in is username + password. The date of birth stays on the profile to tell people apart but is no longer a credential. Passwords are 8-128 characters and stored as `pbkdf2-sha256$iterations$salt$key` using only the Go standard library (no extra dependency); the iteration count is stored per hash so it can be raised later. Accounts created before passwords existed have an empty hash: the first sign-in supplies their date of birth once plus a new password, after which the date no longer works.

**Why.** A date of birth is not a secret, and the superadmin account can grant admin, so it needed a real credential.

**Left out on purpose.** Password reset by email (no email is required at sign-up). A forgotten password is cleared by the super admin: `UPDATE users SET password_hash = '' WHERE username = '...'`, after which the person uses the one-time date-of-birth path to choose a new one.

## ADR: Super admin account tools

The super admin can add, rename, reset the password of, and delete people (`POST /people`, `PUT /people/{id}/username`, `PUT /people/{id}/password`, `DELETE /people/{id}`). Resetting or renaming someone else signs them out everywhere. The super admin may rename or reset their own account but not delete it. `SUPERADMIN_USERNAME` only *creates* the first superadmin (it applies only while no superadmin exists), so renaming the super admin can't let someone else claim the old username and the role.

## ADR: No silent fallback to demo mode

Demo mode (data kept in one browser) is chosen only when there is plainly no API (404 or a static page, or localhost). If a deployed site's API doesn't answer, the app retries and then shows an error with a Retry button.

## ADR: Registered players and role-aware balancing

**Decision.** Organisers add registered people through `GET /tournaments/{id}/candidates` and `POST /tournaments/{id}/players`, not by typing user ids into the roster: the roster endpoint still refuses to attach an account to a player, so only these endpoints can link one. Search returns names, usernames and the person's self-ratings for that sport only, and only to that tournament's organisers. Tournament players store a role (`specialization`) and per-skill ratings (`skills`, migration 004), copied from the profile when someone joins or is added, or typed in for guests.

Team balancing deals the scarcest role first (one keeper per team before anything else), then evens out strength with like-for-like swaps between teams (which never upset the role spread or team sizes), minimising the spread of team totals plus half-weight spreads per skill. It restarts from a few different shuffles and keeps the most even result. Over 200 random 20-player cricket squads the worst gap between team averages was 0.4 and the mean 0.2; 240 players balance in about 0.2 s.

Cricket's catalog minimum team size is now 3, so 5- and 6-a-side formats are listed honestly (the servers already allowed teams from 2).

## ADR: Tournament schedule, calendar files and invites

**Decision.** Tournaments have optional `startsAt`, `endsAt` (UTC instants) and `venue` (migration 005, with a database check that an end needs an earlier start). Times are entered as a local day plus start and end times (an end at or before the start means after midnight; a checkbox allows several days) and always shown in the viewer's own time zone; messages sent to others include the zone. Registration must close by the start while it's open, enforced by both servers.

Calendar files come from `GET /tournaments/{id}/calendar.ics` in server mode, because phones open calendar files from a real URL far more reliably than from a blob; demo mode builds the same file in the browser. Google Calendar gets a prefilled link. "Invite players" uses the Web Share API where it exists (phones) and copies the message and link otherwise.

**Not done.** Link previews in chat apps still show the generic Matchday card: per-tournament Open Graph tags would need the server to render each tournament page's `<head>`.

## ADR: Migrations behind a connection pooler (incident, Dec 10)

**What happened.** After PR #9 deployed migration 005, production answered "unavailable". Migrations ran at each instance's start under a *session* advisory lock on a dedicated connection. Behind Neon's transaction-pooling proxy each statement can land on a different server connection, so that lock didn't reliably serialise instances (several fresh instances could run 005 at once, and the losers failed) and could stay held by a pooled connection. A failed start was also cached for the life of the instance, so a broken instance never recovered.

**Fix.** All pending migrations run in one transaction under `pg_advisory_xact_lock` (released at commit or rollback, safe behind a pooler), with a 20 s timeout and a new lock key so a stale lock can't block. A failed start is retried on a later request (at most every 3 s). A test starts six instances at once against a fresh schema.
