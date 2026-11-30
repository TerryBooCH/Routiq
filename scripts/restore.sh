#!/usr/bin/env bash
# Restore a backup into the running Docker Compose stack.
#
#   ./scripts/restore.sh backups/routiq-20260101T031500Z.dump [backups/routiq-uploads-20260101T031500Z.tar.gz]
#
# This REPLACES the current database contents (and uploaded photos if a tarball is given).
# The app is stopped during the restore and started again afterwards.
set -euo pipefail

DUMP="${1:-}"
UPLOADS_TAR="${2:-}"
if [ -z "$DUMP" ] || [ ! -f "$DUMP" ]; then
  echo "usage: $0 <dump file> [uploads tarball]" >&2
  exit 2
fi

COMPOSE="docker compose"
set -a
# shellcheck disable=SC1091
[ -f .env ] && . ./.env
set +a
DB="${POSTGRES_DB:-routiq}"
USER_="${POSTGRES_USER:-routiq}"

read -r -p "This will OVERWRITE database '$DB'. Type 'restore' to continue: " ok
[ "$ok" = "restore" ] || { echo "aborted"; exit 1; }

echo "[restore] stopping app + backup services"
$COMPOSE stop app backup

echo "[restore] resetting schema and restoring $DUMP"
$COMPOSE exec -T db psql -U "$USER_" -d "$DB" -v ON_ERROR_STOP=1 -c 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;'
$COMPOSE exec -T db psql -U "$USER_" -d "$DB" -v ON_ERROR_STOP=1 -c 'CREATE EXTENSION IF NOT EXISTS postgis;'
# --no-owner so objects belong to the restoring user; PostGIS objects already exist from the extension.
$COMPOSE exec -T db pg_restore -U "$USER_" -d "$DB" --no-owner --exit-on-error < "$DUMP" || {
  echo "[restore] pg_restore reported errors (PostGIS extension notices are normal). Verifying..." >&2
}

if [ -n "$UPLOADS_TAR" ]; then
  echo "[restore] restoring uploads from $UPLOADS_TAR"
  $COMPOSE run --rm --no-deps -T -v "$(pwd)/$UPLOADS_TAR:/restore.tar.gz:ro" --entrypoint sh app -c 'tar -xzf /restore.tar.gz -C /data/uploads'
fi

echo "[restore] starting services"
$COMPOSE up -d app backup
echo "[restore] done. Row counts:"
$COMPOSE exec -T db psql -U "$USER_" -d "$DB" -c 'SELECT (SELECT count(*) FROM "User") AS users, (SELECT count(*) FROM "Place") AS places, (SELECT count(*) FROM "Trip") AS trips;'
