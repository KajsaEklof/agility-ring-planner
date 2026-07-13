# agility-ring-planner

A tool for show managers to import, edit, and export dog agility ring plans from Agility Plaza. Upload an XLSX file, drag classes between rings, get real-time clash detection and timing recalculation, then export the edited plan back as XLSX.

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Go — single binary, embeds the React build for production |
| Frontend | React + Vite + TypeScript |
| UI components | shadcn/ui (Base UI variant) + Tailwind CSS |
| Drag and drop | @dnd-kit |
| XLSX parsing | excelize (Go) |
| Deploy | Fly.io |

## Development

Two processes run in parallel. The Vite dev server proxies `/api/*` requests to the Go backend automatically.

**Backend (Go API — port 8080):**
```bash
source .env   # Supabase dev config — required or startup fails
go run .
```

**Frontend (React + Vite — port 5173):**
```bash
cd frontend
nvm use 20
npm run dev
```

Then open [http://localhost:5173](http://localhost:5173).

## Production build

```bash
cd frontend && npm run build && cd ..
go build -o ring-planner .
./ring-planner
```

The Go binary embeds the built React app and serves everything on port 8080.

## Deploy (Fly.io)

```bash
scripts/db-push-prod.sh   # apply pending migrations to the prod database
fly deploy                # Docker builds the frontend and Go binary
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the full workflow: environment
setup, where Supabase config lives (Fly secrets, `.env`, `frontend/.env.production`),
and how dev vs prod databases are kept separate.
