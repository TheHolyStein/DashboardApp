#!/usr/bin/env bash
# Dashboard performance baseline (plan 09, R4). Seeds a temp data dir, starts the production server on it, samples
# RSS and CPU while idle, load-tests /api/pages, and prints bundle sizes. Everything is stopped and deleted at the end.
#
#   tools/perf/run-proxy.sh                 # full run: 5 min idle, 30 s load
#   IDLE_SECONDS=900 tools/perf/run-proxy.sh   # the 15 min idle of R4
#   PERF_DIR=/tmp/perf PORT=8799 tools/perf/run-proxy.sh
#
# Needs a built tree (`pnpm build`) and Node 24. It never touches /var/lib/dashboard: the seed refuses real data dirs.
# On the Futro, run it as the dashboard user from the checkout WHILE the real service is stopped or on another PORT.
set -euo pipefail
cd "$(dirname "$0")/../.."
PERF_DIR="${PERF_DIR:-$(mktemp -d)}"
PORT="${PORT:-8799}"
IDLE_SECONDS="${IDLE_SECONDS:-300}"
LOAD_SECONDS="${LOAD_SECONDS:-30}"
PW="demo-password-1234"
PID=""
cleanup() {
  [ -n "$PID" ] && kill "$PID" 2>/dev/null || true
  rm -rf "$PERF_DIR"
}
trap cleanup EXIT

mkdir -p "$PERF_DIR/config"
head -c 32 /dev/urandom > "$PERF_DIR/config/secret.key"
chmod 600 "$PERF_DIR/config/secret.key"

echo "== seed"
pnpm --silent seed:demo "$PERF_DIR" --force

echo "== start server (127.0.0.1:$PORT)"
NODE_ENV=production DASH_DATA_DIR="$PERF_DIR" DASH_PORT="$PORT" DASH_BASE_URL="http://127.0.0.1:$PORT" \
  node apps/server/dist/main.js > "$PERF_DIR/server.log" 2>&1 &
PID=$!
for _ in $(seq 1 60); do
  curl -fs "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break
  curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break
  sleep 1
done
kill -0 "$PID" || { cat "$PERF_DIR/server.log"; exit 1; }
echo "server pid $PID"

echo "== idle: ${IDLE_SECONDS}s, sample every 10 s (budget RSS < 200 MB, CPU < 2 %)"
sleep 20 # let start-up jobs settle before sampling
node tools/perf/sample.mjs "$PID" "$IDLE_SECONDS" 10

echo "== load: 20 connections, ${LOAD_SECONDS}s on /api/pages (budget p99 < 150 ms, 0 errors)"
node tools/perf/load.mjs "http://127.0.0.1:$PORT" "Demo Admin" "$PW" --path /api/pages -c 20 -d "$LOAD_SECONDS" || echo "LOAD BUDGET MISSED"
echo "rss after load: $(awk '/VmRSS/ {printf "%.1f MB", $2/1024}' /proc/"$PID"/status)"

echo "== database (budget < 150 MB)"
du -sb "$PERF_DIR"/dashboard.sqlite* | awk '{s+=$1} END {printf "%.1f MB (db + wal)\n", s/1e6}'

echo "== bundles (budget: shell < 150 KB gzip, module chunk < 60 KB gzip)"
node tools/perf/bundle.mjs || echo "BUNDLE BUDGET MISSED"
