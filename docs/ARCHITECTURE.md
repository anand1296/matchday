# Architecture

Matchday is a React single-page app with a small Go API in front of Postgres. The interesting part is the split of responsibilities.

## Who does what

| Concern | Lives in | Why |
|---|---|---|
| Draws, pairings, brackets, scoring rules, standings, "what's next" | `src/engine` (TypeScript, pure) | One tested implementation; instant UI; no network round-trip to preview a draw |
| Who may write, deadlines, capacity, identity, revision conflicts | Go server (and `localApi.ts` with identical rules) | Never trust the browser for authorisation |
| Persistence | Postgres | Durable, shared between users |
| Sports knowledge (rules text, formats, scoring, presets) | `catalog/sports.json` | Shared by web (import) and Go (`go:embed`) so they can't drift |

## Frontend

```
src/
  engine/       types · util(rng) · matches · scoring · standings · roundRobin · knockout
                seeding · groups · swiss · lineups(rubbers, chess boards) · balance · roster
                lifecycle(generateDraw, submitResult, advance…) · config
  platform/     types(Api) · localApi · httpApi · connect(probe /api/health) · validate
  state/        store(useSyncExternalStore) · route(hash) · session · toast · resource(use())
  features/     tournaments · account · sports · home · balancer
  components/   ui kit · ErrorBoundary
```

- **Pages read data with React 19 `use()`** through a tiny cache (`state/resource.ts`). A mutation *primes* the cache with the server's response (marked fulfilled so it doesn't flash the Suspense fallback); opening a tournament always refetches.
- **Hash routing** keeps static hosting trivial and every tournament linkable.
- **The engine has no React or DOM imports**, so Node's built-in test runner exercises it directly (`tests/engine.test.ts`).
- **`Api` is an interface.** `connect()` probes `/api/health`; a Matchday server means `httpApi`, anything else means `localApi`. Both satisfy `docs/SPEC.md`, and `tests/localApi.test.ts` pins the permission rules the Go server must match.

## Tournament lifecycle

```
registration ──draw──▶ live ──(final result / organiser finishes)──▶ completed
   join / withdraw        scores · next Swiss round · extra league round
   admin roster edits     league → knockout · groups → knockout
```

`generateDraw` turns entries into fixtures; `submitResult` validates a result, completes the match and propagates winners/losers into dependent bracket slots; `computeProgress` derives the phase, label, podium and the organiser's next actions. The server stores whatever the engine produced and bumps the tournament's `revision`.

## Backend

```
cmd/server/main.go     standalone binary (+ serves ./dist)
api/index.go           Vercel function → server.Vercel
backend/server         routes, middleware, handlers, validation, rate limiting
backend/store          SQL (database/sql), migrations (embedded), transactions
backend/auth           session tokens and ids
catalog/               go:embed of sports.json
```

Request path: `recover → security headers → access log → (mux) → CSRF header check → session lookup → handler`. Handlers that change a tournament run in one transaction that locks the tournament row (`SELECT … FOR UPDATE`), re-checks permissions against fresh data, applies the change and bumps `revision`.

### Data model

```
users ─┬─ sessions            (hashed tokens, expiry)
       ├─ custom_sports       (full SportDef as jsonb)
       └─ tournaments ─┬─ tournament_admins
                       ├─ players ──┐
                       ├─ entries ──┴─ entry_players   (a player is in at most one entry)
                       └─ matches                       (engine document as jsonb + indexed columns)
```

Deleting a user deletes the tournaments they own; in other tournaments their player row stays as a plain name (user link and username cleared).

### Vercel

`vercel.json` rewrites `/api/:path*` to `/api/index?__route=:path*`; `server.Vercel` restores the original path and serves it from a handler built once per instance. Static assets are served by Vercel; the CSP and other security headers are set in `vercel.json`.

## Testing pyramid

| Level | Tool | Covers |
|---|---|---|
| Engines | `node --test` | draws, Swiss pairing, scoring validity, standings, rubbers/boards, lifecycle, roster balancing |
| API rules | `node --test` | local API permissions, deadlines, conflicts |
| Go unit | `go test` | validation, CSRF, rate limiting, tokens, routing |
| Go integration | `go test` + Postgres | the full lifecycle over HTTP (set `TEST_DATABASE_URL`) |
| End-to-end | Playwright | both headline use cases, signed in as different people |
