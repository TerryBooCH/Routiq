#!/usr/bin/env bash
# Runs backup.sh once at start-up and then daily at ~03:15 UTC. Used by the `backup` compose service.
set -u
while true; do
  /scripts/backup.sh || echo "[backup] FAILED - will retry at next interval" >&2
  now=$(date -u +%s)
  next=$(date -u -d "tomorrow 03:15" +%s 2>/dev/null || echo $((now + 86400)))
  sleep $((next - now))
done
