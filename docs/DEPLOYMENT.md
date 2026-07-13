# Deployment

The app runs as a single Go binary on Fly.io (`agility-ring-planner`, region `lhr`)
with the React frontend embedded at build time. Data and auth live in Supabase, with
two separate projects:

| Environment | Supabase project | Ref |
|---|---|---|
| Development | Ring Planner Dev | `zcnozrtwfvwzwmhmwaqp` |
| Production | Ring Planner Prod | `ltnacilzcvuiqvqiifqm` |

The Supabase CLI stays **linked to dev only**. Production is always targeted
explicitly (`--db-url`, `--project-ref`) so day-to-day development can never
accidentally touch prod.

## Where configuration lives

The same logical values exist in four places, split by environment and by
build-time vs runtime:

| File / store | Used by | When | Committed? |
|---|---|---|---|
| `.env` (repo root) | Go backend, deploy scripts | Local dev — run `source .env` first | No |
| `frontend/.env.local` | Vite dev server | `npm run dev` | No |
| `frontend/.env.production` | Vite build (baked into the JS bundle) | `npm run build` / `fly deploy` | Yes |
| Fly secrets | Go backend on Fly | Injected as env vars at machine boot | — |

Key facts:

- The Go binary reads plain OS env vars (`SUPABASE_URL`, `SUPABASE_ANON_KEY`);
  it never loads `.env` itself. Locally, `source .env` before `go run .`.
- The frontend's Supabase URL and key are **baked into the bundle at build
  time**. Vite gives `.env.production` priority over `.env.local` during
  `npm run build`, so production deploys automatically use prod values.
- The anon key (`sb_publishable_…`) is publishable by design — safe to commit
  and to expose in the bundle. Row Level Security is what protects the data.
- There is no `SUPABASE_JWT_SECRET`: the backend verifies JWTs against the
  project's public JWKS endpoint (`auth.go`), derived from `SUPABASE_URL`.
- `.dockerignore` excludes `.env` and `**/.env.local` so local secrets
  (including the prod DB password) never reach the Docker build context.

## One-time production setup

1. Get the prod publishable anon key from the Supabase dashboard
   (**Settings → API Keys**) and paste it into `frontend/.env.production`.
2. Set the backend's runtime config on Fly:

   ```bash
   fly secrets set \
     SUPABASE_URL=https://ltnacilzcvuiqvqiifqm.supabase.co \
     SUPABASE_ANON_KEY=<prod-anon-key>
   ```

3. Add the prod database URL to `.env` (used only by the migration script):

   ```bash
   export SUPABASE_PROD_DB_URL=postgresql://postgres:<password>@db.ltnacilzcvuiqvqiifqm.supabase.co:5432/postgres
   ```

   Note: the direct `db.<ref>` hostname is IPv6-only. From an IPv4-only network
   (e.g. GitHub Actions), use the session-pooler URL from the dashboard's
   **Connect** screen instead.

## Deploying a release

```bash
scripts/db-push-prod.sh   # 1. apply pending migrations to prod
fly deploy                # 2. build (Docker) and release the app
```

`scripts/db-push-prod.sh` always dry-runs first — it prints the migrations that
would be applied and asks for confirmation. Use `--dry-run` to only preview.
Migrations are tracked in `supabase_migrations.schema_migrations` on the prod
database, so the push is incremental and safe to re-run.

`fly deploy` builds everything inside Docker (frontend → Go binary with
embedded assets); no local build step is needed. Without the Fly secrets set,
the new binary exits at startup with "SUPABASE_URL not set" and the deploy
fails health checks.

## Migrations in development

Normal Supabase CLI workflow against the linked dev project:

```bash
supabase migration new <name>   # create supabase/migrations/<ts>_<name>.sql
supabase db push                # apply to the linked dev project
```

Never run `supabase link` against the prod project — the prod path is
`scripts/db-push-prod.sh` only.
