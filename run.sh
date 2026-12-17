#!/usr/bin/env bash
# TRAILFORGE one-command runner.
# Builds the production game (unless --no-build / --dev) and serves it on
# 127.0.0.1, then opens it in your default browser.
#
#   ./run.sh                 build + serve + open  (http://127.0.0.1:4173)
#   ./run.sh --dev           Vite dev server with hot reload (port 5173)
#   ./run.sh --no-build      serve the existing dist/ without rebuilding
#   ./run.sh --no-open       don't launch a browser
#   ./run.sh --port 8080     preferred port (first free port at/after it is used)
set -euo pipefail
cd "$(dirname "$0")"

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

MODE="preview"
OPEN=1
BUILD=1
START_PORT="${TRAILFORGE_PORT:-}"

usage() {
  sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
}

while [ $# -gt 0 ]; do
  case "$1" in
    --dev) MODE="dev" ;;
    --no-open) OPEN=0 ;;
    --no-build) BUILD=0 ;;
    --port) shift; START_PORT="${1:-}"; [ -n "$START_PORT" ] || { echo "error: --port needs a number"; exit 2; } ;;
    --port=*) START_PORT="${1#*=}" ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1"; echo; usage; exit 2 ;;
  esac
  shift
done

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "TRAILFORGE needs Node.js 20+ and npm. Install Node from https://nodejs.org or 'brew install node', then re-run ./run.sh."
  exit 1
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Node.js 20+ is required (found $(node --version))."
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "▸ Installing local npm packages (three, vite, fonts, test tooling)…"
  npm install --no-audit --no-fund
fi

if [ "$MODE" = "dev" ]; then
  [ -n "$START_PORT" ] || START_PORT=5173
  BUILD=0
else
  [ -n "$START_PORT" ] || START_PORT=4173
fi

if [ "$MODE" = "preview" ] && [ "$BUILD" = "1" ]; then
  echo "▸ Building TRAILFORGE…"
  npm run build >/tmp/trailforge-build.log 2>&1 || { echo "Build failed:"; tail -n 25 /tmp/trailforge-build.log; exit 1; }
  tail -n 1 /tmp/trailforge-build.log
fi
if [ "$MODE" = "preview" ] && [ ! -f dist/index.html ]; then
  echo "▸ No dist/ yet — building first…"
  npm run build >/tmp/trailforge-build.log 2>&1 || { echo "Build failed:"; tail -n 25 /tmp/trailforge-build.log; exit 1; }
  tail -n 1 /tmp/trailforge-build.log
fi

# Pick the first free port at/after START_PORT so a leftover server never blocks startup.
PORT="$(node -e '
const net = require("net");
const start = Number(process.argv[1]) || 4173;
let p = start;
(function probe() {
  const s = net.createServer();
  s.once("error", () => { p++; if (p > start + 100) process.exit(1); probe(); });
  s.once("listening", () => s.close(() => console.log(p)));
  s.listen(p, "127.0.0.1");
})();
' "$START_PORT")"

URL="http://127.0.0.1:${PORT}/"
echo
echo "  TRAILFORGE — Offroad Expeditions"
echo "  ────────────────────────────────────────────────"
echo "  Playing at : ${URL}"
if [ "$PORT" != "$START_PORT" ]; then echo "  (port ${START_PORT} was busy — using ${PORT})"; fi
echo "  Controls   : WASD/arrows drive · Space handbrake · Shift low range"
echo "               R recover · C camera · Esc pause"
echo "  Stop       : press Ctrl+C"
echo

ARGS=(--host 127.0.0.1 --port "$PORT" --strictPort)
if [ "$OPEN" = "1" ]; then ARGS+=(--open); fi

if [ "$MODE" = "dev" ]; then
  exec npm run dev -- "${ARGS[@]}"
else
  exec npm run preview -- "${ARGS[@]}"
fi
