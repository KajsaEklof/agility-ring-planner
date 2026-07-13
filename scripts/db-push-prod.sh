#!/usr/bin/env bash
set -euo pipefail

# Push local migrations in supabase/migrations/ to the PROD database.
#
# Targets prod explicitly via --db-url so it works regardless of which
# project the Supabase CLI is currently linked to (dev stays linked).
#
# Requires SUPABASE_PROD_DB_URL, either exported in the shell or set in
# the repo-root .env file:
#   export SUPABASE_PROD_DB_URL=postgresql://postgres:<password>@db.<prod-ref>.supabase.co:5432/postgres
#
# Usage:
#   scripts/db-push-prod.sh            # dry-run, then confirm before applying
#   scripts/db-push-prod.sh --dry-run  # only show what would be applied

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo_root"

if [[ -z "${SUPABASE_PROD_DB_URL:-}" && -f .env ]]; then
  # shellcheck disable=SC1091
  source .env
fi

if [[ -z "${SUPABASE_PROD_DB_URL:-}" ]]; then
  echo "error: SUPABASE_PROD_DB_URL is not set (export it or add it to .env)" >&2
  exit 1
fi

echo "==> Dry run: migrations that would be applied to PROD"
supabase db push --dry-run --db-url "$SUPABASE_PROD_DB_URL"

if [[ "${1:-}" == "--dry-run" ]]; then
  exit 0
fi

echo
read -r -p "Apply these migrations to PROD? [y/N] " answer
if [[ "$answer" != "y" && "$answer" != "Y" ]]; then
  echo "Aborted."
  exit 1
fi

supabase db push --db-url "$SUPABASE_PROD_DB_URL"
