#!/usr/bin/env bash
# Creates a consistent backup: a PostgreSQL custom-format dump + a tarball of uploaded photos.
# Runs inside the `backup` compose service (PG* env vars set) or on the host via:  ./scripts/backup.sh
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/backups}"
UPLOADS_DIR="${UPLOADS_DIR:-/uploads}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

if [ ! -d "$BACKUP_DIR" ]; then mkdir -p "$BACKUP_DIR"; fi
umask 077

echo "[backup] dumping database ${PGDATABASE:-?} -> $BACKUP_DIR/routiq-$STAMP.dump"
pg_dump --format=custom --no-owner --file="$BACKUP_DIR/routiq-$STAMP.dump"

if [ -d "$UPLOADS_DIR" ] && [ -n "$(ls -A "$UPLOADS_DIR" 2>/dev/null || true)" ]; then
  echo "[backup] archiving uploads -> $BACKUP_DIR/routiq-uploads-$STAMP.tar.gz"
  tar -czf "$BACKUP_DIR/routiq-uploads-$STAMP.tar.gz" -C "$UPLOADS_DIR" .
fi

# verify the dump is readable before we trust it (and before pruning old ones)
pg_restore --list "$BACKUP_DIR/routiq-$STAMP.dump" > /dev/null
echo "[backup] verified routiq-$STAMP.dump"

# retention
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'routiq-*.dump' -o -name 'routiq-uploads-*.tar.gz' \) -mtime "+$KEEP_DAYS" -print -delete || true
echo "[backup] done"
