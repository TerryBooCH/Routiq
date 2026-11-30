#!/usr/bin/env bash
# Verifies that data survives a full container restart (scenario 19). Requires a running stack with a reachable app.
#
#   BASE_URL=https://localhost ./scripts/check-persistence.sh     (use -k behaviour automatically for localhost)
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost}"
CURL=(curl -fsS -k -c /tmp/routiq-cj -b /tmp/routiq-cj -H "Origin: $BASE_URL" -H "Content-Type: application/json")
EMAIL="persist-$(date +%s)@test.local"
NAME="Persistence Probe $(date +%s)"

echo "[1/5] register user + save a place"
"${CURL[@]}" -X POST "$BASE_URL/api/auth/register" -d "{\"email\":\"$EMAIL\",\"name\":\"Probe\",\"password\":\"correct-horse-battery\"}" > /dev/null
"${CURL[@]}" -X POST "$BASE_URL/api/places" -d "{\"name\":\"$NAME\",\"lat\":1.3,\"lng\":103.8}" > /dev/null

echo "[2/5] restarting ALL containers (docker compose restart)"
docker compose restart
echo "[3/5] waiting for health"
for i in $(seq 1 60); do
  if curl -fsS -k "$BASE_URL/api/health" > /dev/null 2>&1; then break; fi
  sleep 2
done

echo "[4/5] logging in again and reading the place back"
rm -f /tmp/routiq-cj
"${CURL[@]}" -X POST "$BASE_URL/api/auth/login" -d "{\"email\":\"$EMAIL\",\"password\":\"correct-horse-battery\"}" > /dev/null
RESULT="$("${CURL[@]}" "$BASE_URL/api/places?q=Persistence")"
echo "$RESULT" | grep -q "$NAME" && echo "[5/5] PASS: data survived the restart" || { echo "FAIL: place not found after restart" >&2; exit 1; }

echo "Optional stronger check: docker compose down && docker compose up -d  (named volumes are kept; 'down -v' would delete them)"
