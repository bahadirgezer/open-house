#!/bin/sh
# In its container: starts a run every day at RUN_AT, in the time zone TZ, for as long as the container is up (compose.yaml).
# It looks at the clock every minute, so a computer that slept, and summer time, do not move the hour. A day on which it was off is left out.

set -eu
cd "$(dirname "$0")/.."
[ -n "${HOUSE_TOKEN:-}" ] || { echo "stopped: there is no data/run.env with the run's token in it. docs/deploy.md says how it is made" >&2; exit 1; }

while :; do
  now=$(date +%s)
  next=$(date -d "today $RUN_AT" +%s)
  [ "$next" -gt "$now" ] || next=$(date -d "tomorrow $RUN_AT" +%s)
  echo "The next run is on $(date -d "@$next" '+%A %-d %B at %H:%M')."
  while [ "$(date +%s)" -lt "$next" ]; do sleep 60; done
  uv run python deploy/run.py || echo "The next one goes on from there."
done
