# agility-ring-planner

A tool for show managers to import, validate, and export dog agility ring plans from Agility Plaza.

## Development

Two processes run in parallel. The Vite dev server proxies `/api/*` requests to the Go backend automatically.

**Backend (Go API — port 8080):**
```bash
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
cd frontend && npm run build && cd ..
fly deploy
```
