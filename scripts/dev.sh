#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="$ROOT_DIR/.dev-logs"
LOCAL_ONLY=0
FORCE_REBUILD=0
FORCE_RESTART=0

usage() {
  cat <<EOF
Usage: $(basename "$0") [--local-only] [--rebuild] [--restart] [--help]

One-command local development launcher for MateOne.
  --local-only   Start only the Rust 4-in-1 daemon (:8081-8084) + React Web UI (:5173), no JDK required.
  --rebuild      Force rebuilding Rust daemon and Java control plane artifacts before launch.
  --restart      Stop already-running MateOne dev services on target ports before starting fresh.
  --help         Show this help message.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --local-only) LOCAL_ONLY=1; shift ;;
    --rebuild)    FORCE_REBUILD=1; FORCE_RESTART=1; shift ;;
    --restart)    FORCE_RESTART=1; shift ;;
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

inspect_port() {
  local port="$1"
  local health_url="$2"
  if command -v curl >/dev/null 2>&1 && curl -fsS --max-time 1 "$health_url" >/dev/null 2>&1; then
    echo "healthy"
    return
  fi
  if command -v lsof >/dev/null 2>&1; then
    local proc
    proc="$(lsof -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | awk 'NR==2 {print $1 " (pid " $2 ")"}' || true)"
    if [[ -n "$proc" ]]; then
      echo "occupied:$proc"
      return
    fi
  fi
  echo "free"
}

stop_port_listeners() {
  local port="$1"
  if command -v lsof >/dev/null 2>&1; then
    local pids
    pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
    if [[ -n "$pids" ]]; then
      echo "$pids" | xargs kill -TERM >/dev/null 2>&1 || true
      sleep 0.5
    fi
  fi
}

rust_status="$(inspect_port "$RUNTIME_PORT" "http://127.0.0.1:${RUNTIME_PORT}/health")"
java_status="skipped"
if [[ "$LOCAL_ONLY" -eq 0 ]]; then
  java_status="$(inspect_port "$JAVA_PORT" "http://127.0.0.1:${JAVA_PORT}/api/v1/health")"
fi
web_status="$(inspect_port "$WEB_PORT" "http://127.0.0.1:${WEB_PORT}/")"

if [[ "$FORCE_RESTART" -eq 1 ]]; then
  for p in "$BRIDGE_PORT" "$RUNTIME_PORT" "${MATEONE_RELAY_PORT:-8083}" "${MATEONE_MCP_PORT:-8084}" "$WEB_PORT"; do
    stop_port_listeners "$p"
  done
  if [[ "$LOCAL_ONLY" -eq 0 ]]; then
    stop_port_listeners "$JAVA_PORT"
  fi
  rust_status="free"
  [[ "$LOCAL_ONLY" -eq 0 ]] && java_status="free"
  web_status="free"
fi

if [[ "$rust_status" == occupied:* ]]; then
  echo "Error: Port :$RUNTIME_PORT (Agent Runtime) is already in use by ${rust_status#occupied:}." >&2
  echo "Stop that process or override with: MATEONE_RUNTIME_PORT=<port> $0" >&2
  exit 1
fi
if [[ "$java_status" == occupied:* ]]; then
  echo "Error: Port :$JAVA_PORT (Java Control Plane) is already in use by ${java_status#occupied:}." >&2
  echo "Stop that process or override with: SERVER_PORT=<port> $0" >&2
  exit 1
fi
if [[ "$web_status" == occupied:* ]]; then
  echo "Error: Port :$WEB_PORT (Vite Web UI) is already in use by ${web_status#occupied:}." >&2
  echo "Stop that process or override with: MATEONE_WEB_PORT=<port> $0" >&2
  exit 1
fi

if [[ "$FORCE_REBUILD" -eq 1 || ! -x "$RUST_BIN" ]] && [[ "$rust_status" != "healthy" ]]; then
  echo "==> Building Rust daemon (mateone-cli)..."
  cargo build --manifest-path "$ROOT_DIR/rust/Cargo.toml" --bin mateone
fi

if [[ ! -d "$ROOT_DIR/apps/web/node_modules" ]] && [[ "$web_status" != "healthy" ]]; then
  echo "==> Installing Web UI dependencies..."
  npm --prefix "$ROOT_DIR/apps/web" install
fi

if [[ "$LOCAL_ONLY" -eq 0 ]] && [[ "$java_status" != "healthy" ]]; then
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
  if [[ ${#PIDS[@]} -gt 0 ]]; then
    echo ""
    echo "==> Stopping MateOne local services..."
    for pid in "${PIDS[@]}"; do
      if kill -0 "$pid" >/dev/null 2>&1; then
        kill -TERM "$pid" >/dev/null 2>&1 || true
      fi
    done
    sleep 0.5
    for pid in "${PIDS[@]}"; do
      if kill -0 "$pid" >/dev/null 2>&1; then
        kill -KILL "$pid" >/dev/null 2>&1 || true
      fi
    done
  fi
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

if [[ "$rust_status" == "healthy" ]]; then
  echo "==> Reusing already-running Rust 4-in-1 daemon (:$BRIDGE_PORT / :$RUNTIME_PORT)..."
else
  echo "==> Starting Rust 4-in-1 daemon (:$BRIDGE_PORT / :$RUNTIME_PORT)..."
  (cd "$ROOT_DIR" && exec "$RUST_BIN" daemon) >"$LOG_DIR/rust-daemon.log" 2>&1 &
  PIDS+=($!)
fi

if [[ "$LOCAL_ONLY" -eq 0 ]]; then
  if [[ "$java_status" == "healthy" ]]; then
    echo "==> Reusing already-running Java Control Plane (:$JAVA_PORT)..."
  else
    echo "==> Starting Java Control Plane (:$JAVA_PORT)..."
    (cd "$ROOT_DIR/java" && exec java -jar "$JAVA_JAR" --server.port="$JAVA_PORT") >"$LOG_DIR/java-control-plane.log" 2>&1 &
    PIDS+=($!)
  fi
fi

if [[ "$web_status" == "healthy" ]]; then
  echo "==> Reusing already-running React Web Workbench (:$WEB_PORT)..."
else
  echo "==> Starting React Web Workbench (:$WEB_PORT)..."
  (cd "$ROOT_DIR" && exec npm --prefix apps/web run dev -- --host 127.0.0.1 --port "$WEB_PORT") >"$LOG_DIR/web-dev.log" 2>&1 &
  PIDS+=($!)
fi

wait_for_url "LLM Bridge" "http://127.0.0.1:${BRIDGE_PORT}/health" 30
wait_for_url "Agent Runtime" "http://127.0.0.1:${RUNTIME_PORT}/health" 30
if [[ "$LOCAL_ONLY" -eq 0 ]]; then
  wait_for_url "Java Control Plane" "http://127.0.0.1:${JAVA_PORT}/api/v1/health" 45
fi
wait_for_url "Vite Web UI" "http://127.0.0.1:${WEB_PORT}/" 30

ENTRY_URL="http://127.0.0.1:${WEB_PORT}/chat"
if [[ "$LOCAL_ONLY" -eq 1 ]]; then
  ENTRY_URL="http://127.0.0.1:${WEB_PORT}/chat?mode=local"
fi

echo ""
echo "================================================================"
echo "  MateOne is ready!"
echo "  Web Workbench:   $ENTRY_URL"
echo "  Rust Bridge/API: http://127.0.0.1:${BRIDGE_PORT} / :${RUNTIME_PORT}"
if [[ "$LOCAL_ONLY" -eq 0 ]]; then
  echo "  Java Backend:    http://127.0.0.1:${JAVA_PORT}"
else
  echo "  Mode:            Local-Only (Rust + Web; auto-enters Local Offline)"
fi
echo "  Logs:            $LOG_DIR"
if [[ ${#PIDS[@]} -gt 0 ]]; then
  echo "  Press Ctrl+C to stop services started by this launch."
fi
echo "================================================================"

if [[ ${#PIDS[@]} -gt 0 ]]; then
  wait
fi
