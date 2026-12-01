#!/bin/sh
set -e
echo "[routiq] applying database migrations..."
ok=0
for i in 1 2 3 4 5 6 7 8 9 10; do
  if node /prisma-cli/node_modules/prisma/build/index.js migrate deploy --schema /app/prisma/schema.prisma; then ok=1; break; fi
  echo "[routiq] database not ready (attempt $i), retrying in 3s"
  sleep 3
done
# Don't start serving on a schema that doesn't match the code.
if [ "$ok" != 1 ]; then echo "[routiq] migrations failed after 10 attempts — not starting" >&2; exit 1; fi
exec "$@"
