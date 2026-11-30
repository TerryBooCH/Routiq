#!/bin/sh
set -e
echo "[routiq] applying database migrations..."
for i in 1 2 3 4 5 6 7 8 9 10; do
  if node /prisma-cli/node_modules/prisma/build/index.js migrate deploy --schema /app/prisma/schema.prisma; then break; fi
  echo "[routiq] database not ready (attempt $i), retrying in 3s"
  sleep 3
done
exec "$@"
