#!/bin/sh
set -e
echo "[routiq] applying database migrations..."
for i in 1 2 3 4 5 6 7 8 9 10; do
  if node node_modules/prisma/build/index.js migrate deploy; then break; fi
  echo "[routiq] database not ready (attempt $i), retrying in 3s"
  sleep 3
done
exec "$@"
