# agility-ring-planner

A tool for show managers to import, edit, and export dog agility ring plans from Agility Plaza. Upload an XLSX file, drag classes between rings, get real-time clash detection and timing recalculation, then export the edited plan back as XLSX. Signed-in users can save plans and let the planner suggest a running order for each ring.

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Go — single binary that embeds the landing page and the React build |
| Frontend | React + Vite + TypeScript, React Router, TanStack Query |
| UI components | shadcn/ui (Base UI variant) + Tailwind CSS v4 |
| Drag and drop | @dnd-kit |
| XLSX parsing | excelize (Go) |
| Auth and storage | Supabase (Auth + Postgres with row-level security) |
| Deploy | Fly.io |

The Go server serves the static landing page at `/`, the React app at `/app`, and the JSON API at `/api`.

## Accounts and anonymous sessions

Supabase provides sign-in and the Postgres database that stores saved plans.

- **Anonymous first.** Every visitor gets an anonymous Supabase session on first page load (`signInAnonymously`). That means anyone can import and edit a plan without signing up.
- **Saving and exporting need an account.** The Go API checks the Supabase JWT (JSON Web Token) against the project's public signing keys. Routes wrapped in `blockAnonymous` reject sessions where `is_anonymous` is true.
- **Converting keeps your work.** Signing up links an email to the *existing* anonymous user (`updateUser`), confirmed by a six-digit code typed into the same tab. The `user_id` doesn't change, so nothing done before signup is lost. See [ADR 0005](docs/adr/0005-anonymous-conversion-via-email-otp.md).
- **Plan tiers.** A `plan` claim in Supabase `app_metadata` (`beta`, `pro`, or absent for free) gates pro features. Go and Postgres (through row-level security policies and triggers) both enforce it, because the publishable key in the frontend lets clients talk to the database directly. See [ADR 0004](docs/adr/0004-plan-gating-via-app-metadata.md).

Database schema and policies live in [supabase/migrations/](supabase/migrations/).

## Development

Two processes run in parallel. The Vite dev server proxies `/api/*` requests to the Go backend automatically.

**Backend (Go API — port 8080):**
```bash
source .env   # SUPABASE_URL and SUPABASE_ANON_KEY for the dev project; startup fails without them
go run .
```

**Frontend (React + Vite — port 5173):**
```bash
cd frontend
nvm use 22    # Vite 8 and ESLint 10 need Node 22
npm run dev
```

Then open [http://localhost:5173/app/](http://localhost:5173/app/).

## Tests

```bash
go test ./...
cd frontend && npm run lint && npm run check:timing-parity
```

Some tests use real ring plans from `testdata/`, which is gitignored. Those tests skip on a fresh clone.

## Production build

```bash
cd frontend && npm run build && cd ..
go build -o agility-ring-planner .
./agility-ring-planner
```

The Go binary embeds the built React app and the landing page, and serves everything on port 8080 (or `$PORT`).

## Deploy (Fly.io)

```bash
scripts/db-push-prod.sh   # apply pending migrations to the prod database
fly deploy                # Docker builds the frontend and Go binary
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the full workflow: environment
setup, where Supabase config lives (Fly secrets, `.env`, `frontend/.env.production`),
and how dev vs prod databases are kept separate.


## Licence

Copyright (c) 2026 Kajsa Eklof. All rights reserved.

This repository is public so it can be read as an example of my work. It is **not** open source: you may view it, but you may not copy, modify, run, deploy or redistribute any part of it without my written permission. See [LICENSE](LICENSE) for the full terms.
