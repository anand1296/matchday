# Contributing

## Setup

```bash
npm install
npm run dev            # local mode: no backend needed
```

Node 22.18+ (tests run TypeScript directly with Node's type stripping) and, for the backend, Go 1.24+ and Postgres 16 (or `docker compose up db`).

## The checks

```bash
npm run check          # typecheck + lint + engine/local-API tests
npm run test:e2e       # Playwright, both use cases (builds the app, serves it, drives Chromium)
go vet ./... && go test ./...
TEST_DATABASE_URL=postgres://matchday:matchday@localhost:5432/matchday_test?sslmode=disable go test ./...
```

On a machine whose Playwright can't download browsers, point it at an installed Chromium: `CHROMIUM_PATH=/path/to/chrome npm run test:e2e`.

## Where things go

- **Game rules, standings, draws, scoring** → `src/engine` (pure TypeScript, no React). Add a test in `tests/engine.test.ts` first.
- **A new built-in game** → `catalog/sports.json` only; both the web app and the Go server read it. Add a catalog test if it introduces a new scoring or team mode.
- **Permissions, deadlines, capacity** → `backend/server` **and** `src/platform/localApi.ts`, plus a test for each. They must stay in step (`docs/SPEC.md`).
- **Schema changes** → a new `backend/store/migrations/NNN_name.sql`. Never edit one that has shipped.
- **UI** → `src/features/...`; shared pieces in `src/components`. Keep controls labelled (the E2E tests find things the way a person would).

## Pull requests

Small, focused branches (`feature/…`, `fix/…`). Fill in the PR template: what changed, how you tested it, and anything reviewers should look at twice. CI must be green: web, Go (with Postgres) and end-to-end.

## Style

TypeScript strict, no `any`, explicit `.ts` import extensions. Go: `gofmt`, standard library first, errors wrapped with context, no logging of request bodies or query strings (dates of birth live there).

## Protecting `main`

`.github/branch-protection.json` holds the settings used for `main` (pull request required, the three CI checks must pass, no force-push or deletion, applies to admins too). To (re)apply: `gh api -X PUT repos/anand1296/matchday/branches/main/protection --input .github/branch-protection.json`.
