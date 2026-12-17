#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="$ROOT_DIR/.dev-logs"
LOCAL_ONLY=0
FORCE_REBUILD=0

usage() {
  cat <<EOF
Usage: $(basename "$0") [--local-only] [--rebuild] [--help]

One-command local development launcher for MateOne.
  --local-only   Start only the Rust 4-in-1 daemon (:8081-8084) + React Web UI (:5173), no JDK required.
  --rebuild      Force rebuilding Rust daemon and Java control plane artifacts before launch.
  --help         Show this help message.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --local-only) LOCAL_ONLY=1; shift ;;
    --rebuild)    FORCE_REBUILD=1; shift ;;
    -h|--help)    usage; exit 0 ;;
    *)            echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
  esac
done

# Load .env cleanly without overwriting already-exported variables
if [[ -f "$ROOT_DIR/.env" ]]; then
  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ -z "$line" || "$line" =~ ^[[:space:]]*# ]] && continue
    if [[ "$line" =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]]; then
      key="${BASH_REMATCH[1]}"
      val="${BASH_REMATCH[2]}"
      val="${val#\"}" ; val="${val%\"}"
      val="${val#\'}" ; val="${val%\'}"
      if [[ -z "${!key+x}" ]]; then
        export "$key=$val"
      fi
    fi
  done < "$ROOT_DIR/.env"
fi

JAVA_PORT="${SERVER_PORT:-18080}"
BRIDGE_PORT="${MATEONE_BRIDGE_PORT:-8081}"
RUNTIME_PORT="${MATEONE_RUNTIME_PORT:-8082}"
WEB_PORT="${MATEONE_WEB_PORT:-5173}"
export VITE_API_TARGET="${VITE_API_TARGET:-http://127.0.0.1:${JAVA_PORT}}"

RUST_BIN="$ROOT_DIR/rust/target/debug/mateone"
JAVA_JAR="$ROOT_DIR/java/mateone-interfaces/target/mateone-interfaces-0.1.0-SNAPSHOT.jar"

mkdir -p "$LOG_DIR"

if [[ "$FORCE_REBUILD" -eq 1 || ! -x "$RUST_BIN" ]]; then
  echo "==> Building Rust daemon (mateone-cli)..."
  cargo build --manifest-path "$ROOT_DIR/rust/Cargo.toml" --bin mateone
fi

if [[ ! -d "$ROOT_DIR/apps/web/node_modules" ]]; then
  echo "==> Installing Web UI dependencies..."
  npm --prefix "$ROOT_DIR/apps/web" install
fi

if [[ "$LOCAL_ONLY" -eq 0 ]]; then
  if ! command -v java >/dev/null 2>&1 || ! command -v mvn >/dev/null 2>&1; then
    echo "Error: java and mvn are required for full-stack mode. Re-run with --local-only for Rust + Web mode." >&2
    exit 1
  fi
  if [[ "$FORCE_REBUILD" -eq 1 || ! -f "$JAVA_JAR" ]]; then
    echo "==> Building Java DDD control plane (mvn -DskipTests install)..."
    (cd "$ROOT_DIR/java" && mvn -q -DskipTests install)
  fi
fi

PIDS=()
cleanup() {
  local rc=$?
  trap - INT TERM EXIT
  echo ""
  echo "==> Stopping MateOne local services..."
  for pid in "${PIDS[@]:-}"; do
    if kill -0 "$pid" >/dev/null 2>&1; then
      kill -TERM "$pid" >/dev/null 2>&1 || true
    fi
  done
  sleep 0.5
  for pid in "${PIDS[@]:-}"; do
    if kill -0 "$pid" >/dev/null 2>&1; then
      kill -KILL "$pid" >/dev/null 2>&1 || true
    fi
  done
  exit "$rc"
}
trap cleanup INT TERM EXIT

wait_for_url() {
  local name="$1"
  local url="$2"
  local retries="${3:-45}"
  local i=0
  while [[ $i -lt $retries ]]; do
    if curl -fsS --max-time 2 "$url" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
    i=$((i + 1))
  done
  echo "Error: $name failed health check at $url within ${retries}s. See logs in $LOG_DIR" >&2
  return 1
}

echo "==> Starting Rust 4-in-1 daemon (:$BRIDGE_PORT / :$RUNTIME_PORT)..."
(cd "$ROOT_DIR" && exec "$RUST_BIN" daemon) >"$LOG_DIR/rust-daemon.log" 2>&1 &
PIDS+=($!)

if [[ "$LOCAL_ONLY" -eq 0 ]]; then
  echo "==> Starting Java Control Plane (:$JAVA_PORT)..."
  (cd "$ROOT_DIR/java" && exec java -jar "$JAVA_JAR" --server.port="$JAVA_PORT") >"$LOG_DIR/java-control-plane.log" 2>&1 &
  PIDS+=($!)
fi

echo "==> Starting React Web Workbench (:$WEB_PORT)..."
(cd "$ROOT_DIR" && exec npm --prefix apps/web run dev -- --host 127.0.0.1 --port "$WEB_PORT") >"$LOG_DIR/web-dev.log" 2>&1 &
PIDS+=($!)

wait_for_url "LLM Bridge" "http://127.0.0.1:${BRIDGE_PORT}/health" 30
wait_for_url "Agent Runtime" "http://127.0.0.1:${RUNTIME_PORT}/health" 30
if [[ "$LOCAL_ONLY" -eq 0 ]]; then
  wait_for_url "Java Control Plane" "http://127.0.0.1:${JAVA_PORT}/api/v1/health" 45
fi
wait_for_url "Vite Web UI" "http://127.0.0.1:${WEB_PORT}/" 30

echo ""
echo "================================================================"
echo "  MateOne is ready!"
echo "  Web Workbench:   http://127.0.0.1:${WEB_PORT}/chat"
echo "  Rust Bridge/API: http://127.0.0.1:${BRIDGE_PORT} / :${RUNTIME_PORT}"
if [[ "$LOCAL_ONLY" -eq 0 ]]; then
  echo "  Java Backend:    http://127.0.0.1:${JAVA_PORT}"
else
  echo "  Mode:            Local-Only (Rust + Web; switch mode to Local Offline in UI)"
fi
echo "  Logs:            $LOG_DIR"
echo "  Press Ctrl+C to stop all services."
echo "================================================================"

wait
