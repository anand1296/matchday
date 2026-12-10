# Specification

What Matchday does and the contract between the web app and the server. Local mode (`src/platform/localApi.ts`) and the Go server (`backend/server`) implement the same contract.

## Accounts

| Field | Required | Rules |
|---|---|---|
| name | yes | 1 to 60 characters |
| username | yes | 3 to 24 of `a-z 0-9 _ . -`, stored lower-case, unique |
| date of birth | yes | a real past date (`YYYY-MM-DD`) |
| email, phone | no | validated only if given |
| sport ratings | no | per sport, 1 to 10; multi-skill sports (cricket) need a rating per skill and a specialization, and store the average as the overall rating |

Sign-in is username + password (PBKDF2-SHA256 hash; `PUT /me/password` changes it). Accounts from before passwords sign in once with `dob` + a new password. Sessions are random tokens in an HttpOnly cookie; only their SHA-256 hash is stored. Writes must carry the `X-Matchday` header (CSRF defence).

## Tournament rules

- **Who:** the creator and any co-organisers (`admins`) can edit details, manage the roster, draw and enter scores. Only the creator can delete the tournament or remove other organisers. Everyone else reads.
- **Registration** is open while `status = registration` **and** the deadline is in the future. Players join (or start/join a team or pair) and withdraw only while it is open. Organisers can edit the roster any time before the draw.
- **Capacity:** `maxEntries` limits teams/pairs/players; teams hold up to `teamSize`, pairs 2.
- **The draw** moves the tournament to `live`, locks the roster and stores entries (now seeded/grouped) and fixtures.
- **Scores** may be saved only by organisers and only after the draw, against the revision they last saw.
- **Completion:** when the engine reports the last stage finished, or the organiser ends a league, the client sends `status: completed`.

## HTTP API (`/api`)

Errors are `{ "error": { "code", "message" } }` with these codes: `invalid` 400, `signed_out` 401, `invalid_login` 401, `forbidden` 403, `csrf` 403, `not_found` 404, `conflict` 409, `closed` 409, `full` 409, `locked` 409, `too_large` 413, `rate_limited` 429, `internal` 500.

| Method & path | Who | Purpose |
|---|---|---|
| `GET /health` | anyone | `{ ok: true, app: "matchday" }`; the web app uses it to detect a server |
| `GET /bootstrap` | anyone | `{ user, customSports }` |
| `POST /auth/signup` | anyone | create account and sign in |
| `POST /auth/login` | anyone | `{ username, dob }` |
| `POST /auth/logout` | anyone | |
| `PATCH /me` | user | name, email, phone |
| `PUT /me/sports` | user | replace ratings |
| `DELETE /me` | user | delete account (their tournaments go too) |
| `POST /sports` | user | create a custom game |
| `DELETE /sports/{id}` | creator | only if no tournament uses it |
| `GET /tournaments` | anyone | summaries, newest first |
| `POST /tournaments` | user | create (validates sport, kind, format, deadline) |
| `GET /tournaments/{id}` | anyone | full document plus `viewer` |
| `PATCH /tournaments/{id}` | admin | name, description, deadline, maxEntries, `startsAt`, `endsAt`, `venue` (`null` clears a time; registration must close by the start; an end needs a start, after it, within 31 days) |
| `GET /tournaments/{id}/calendar.ics` | anyone | The tournament as a one-event calendar file (`text/calendar`), when it has a start time |
| `DELETE /tournaments/{id}` | creator | |
| `POST /tournaments/{id}/admins` | admin | `{ username }` |
| `DELETE /tournaments/{id}/admins/{userId}` | creator (or self) | |
| `POST /tournaments/{id}/join` | user | `{}` or `{ entryId }` or `{ newEntryName }` |
| `DELETE /tournaments/{id}/join` | user | withdraw |
| `PUT /tournaments/{id}/roster` | admin | `{ players, entries }`, before the draw. Players may carry `specialization` and `skills` (checked against the sport; the rating is worked out from the skills) |
| `GET /tournaments/{id}/candidates?q=` | admin | Registered people matching `q` (name or username) who aren't in the tournament, up to 20, with their rating, role and skills for its sport |
| `POST /tournaments/{id}/players` | admin | `{ userIds }` (1-100), before the draw: adds registered people linked to their accounts; people already in are skipped |
| `POST /tournaments/{id}/draw` | admin | `{ entries, matches, config? }` |
| `PATCH /tournaments/{id}/matches` | admin | `{ upsert, remove, status?, baseRevision }` |

A tournament document: `id, name, sportId, ownerId, admins[], status, config, registrationDeadline, maxEntries, description, createdAt, revision, players[], entries[], matches[]`, plus `ownerName` and `viewer { isAdmin, isOwner, playerId }`.

## Sports catalog

`catalog/sports.json` lists, per sport: who can play (`single | double | team`), team sizes, team-tie mode (`direct`, `rubbers` or `boards`), formats, scoring (`score`, `sets` with game rules, or `outcome`), points tables, the knockout tiebreak, rating label/skills, team presets and rule sections. Built-ins: football, basketball, table tennis, badminton, chess, carrom, cricket.

| Sport | Players | Formats | Scoring | Points (W/D/L) |
|---|---|---|---|---|
| Football | teams | league, knockout, groups | goals | 3 / 1 / 0 |
| Basketball | teams | league, knockout, groups | points (no draws; overtime) | 2 / – / 1 |
| Table tennis | singles, doubles, teams (rubbers) | all four | best of 5 games to 11, win by 2 | 2 / 1 / 0 |
| Badminton | singles, doubles, teams (rubbers) | all four | best of 3 games to 21, win by 2 (cap 30) | 2 / 1 / 0 |
| Chess | singles, teams (4 boards) | Swiss, league, knockout, groups | 1-0 / ½-½ / 0-1 | 1 / ½ / 0 (teams 2 / 1 / 0) |
| Carrom | singles, doubles, teams (rubbers) | all four | best of 3 games to 25 | 2 / 1 / 0 |
| Cricket | teams | league, knockout, groups | runs | 2 / 1 / 0 |

## Tie-breaking in tables

League and group tables: points, then the head-to-head mini-table among tied entries, then overall difference, scored, rally-point difference, wins and seed. Swiss: points, Buchholz (sum of opponents' scores), wins, difference, seed.

## Out of scope (for now)

Payments, chat, notifications, passkeys, password reset by email, per-user privacy settings and video. See `docs/DECISIONS.md` for why username + date of birth is a deliberate trade-off.
