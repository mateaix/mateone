#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PASS_COUNT=0
WARN_COUNT=0
FAIL_COUNT=0

if [[ -t 1 ]]; then
  GREEN='\033[0;32m'
  YELLOW='\033[1;33m'
  RED='\033[0;31m'
  CYAN='\033[0;36m'
  BOLD='\033[1m'
  RESET='\033[0m'
else
  GREEN='' YELLOW='' RED='' CYAN='' BOLD='' RESET=''
fi

ok()   { PASS_COUNT=$((PASS_COUNT + 1)); printf "  ${GREEN}[PASS]${RESET} %s\n" "$1"; }
warn() { WARN_COUNT=$((WARN_COUNT + 1)); printf "  ${YELLOW}[WARN]${RESET} %s\n" "$1"; }
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); printf "  ${RED}[FAIL]${RESET} %s\n" "$1"; }

check_port() {
  local port="$1"
  local label="$2"
  local health_url="${3:-}"
  if [[ -n "$health_url" ]] && command -v curl >/dev/null 2>&1 && curl -fsS --max-time 1 "$health_url" >/dev/null 2>&1; then
    ok "Port :$port ($label) -> MATEONE RUNNING"
    return
  fi
  if command -v lsof >/dev/null 2>&1; then
    local proc
    proc="$(lsof -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | awk 'NR==2 {print $1 " (pid " $2 ")"}' || true)"
    if [[ -n "$proc" ]]; then
      warn "Port :$port ($label) -> IN USE by $proc"
    else
      ok "Port :$port ($label) -> FREE"
    fi
  else
    ok "Port :$port ($label) -> unchecked (lsof unavailable)"
  fi
}

printf "${BOLD}MateOne Environment Doctor${RESET} (%s)\n\n" "$ROOT_DIR"

printf "${CYAN}1. Required & Optional Toolchains${RESET}\n"
if command -v rustc >/dev/null 2>&1 && command -v cargo >/dev/null 2>&1; then
  ok "Rust: $(rustc --version) / $(cargo --version)"
else
  fail "Rust toolchain missing (install via https://rustup.rs)"
fi

if command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1; then
  node_ver="$(node -v | sed 's/^v//')"
  node_major="${node_ver%%.*}"
  if [[ "$node_major" -ge 20 ]]; then
    ok "Node.js: v$node_ver (npm $(npm -v))"
  else
    fail "Node.js v$node_ver is too old (require >= 20)"
  fi
else
  fail "Node.js / npm missing (require Node >= 20)"
fi

if command -v java >/dev/null 2>&1; then
  java_ver_raw="$(java -version 2>&1 | head -n 1)"
  java_major="$(echo "$java_ver_raw" | sed -E 's/.*"([0-9]+).*/\1/' || echo "0")"
  if [[ "$java_major" =~ ^[0-9]+$ ]] && [[ "$java_major" -ge 21 ]]; then
    ok "Java: $java_ver_raw"
  else
    warn "Java < 21 ($java_ver_raw) — full-stack needs JDK 21, or run: make dev-local"
  fi
else
  warn "Java JDK missing — full-stack needs JDK 21, or run local-only mode: make dev-local"
fi

if command -v mvn >/dev/null 2>&1; then
  ok "Maven: $(mvn -v 2>/dev/null | head -n 1)"
else
  warn "Maven missing — required only for Java full-stack mode (make dev-local works without Maven)"
fi

if command -v python3 >/dev/null 2>&1; then
  ok "Python: $(python3 --version 2>&1)"
else
  warn "Python 3 missing (needed only for .harness/verify.py)"
fi

if command -v docker >/dev/null 2>&1; then
  ok "Docker: $(docker --version)"
else
  warn "Docker not found (optional; needed only for docker compose)"
fi

printf "\n${CYAN}2. Service Ports${RESET}\n"
check_port 8081 "LLM Bridge"    "http://127.0.0.1:8081/health"
check_port 8082 "Agent Runtime" "http://127.0.0.1:8082/health"
check_port 8083 "Relay"         "http://127.0.0.1:8083/health"
check_port 8084 "MCP Gateway"   "http://127.0.0.1:8084/health"
check_port 18080 "Java Control Plane" "http://127.0.0.1:18080/api/v1/health"
check_port 5173 "Vite Web UI"   "http://127.0.0.1:5173/"

printf "\n${CYAN}3. Local Model Runtimes${RESET}\n"
for endpoint in \
  "Ollama|http://127.0.0.1:11434/api/tags" \
  "LM Studio|http://127.0.0.1:1234/v1/models" \
  "Magpie|http://127.0.0.1:11435/v1/models"
do
  name="${endpoint%%|*}"
  url="${endpoint#*|}"
  if command -v curl >/dev/null 2>&1 && curl -fsS --max-time 1 "$url" >/dev/null 2>&1; then
    ok "$name reachable ($url)"
  else
    warn "$name not detected at $url (optional)"
  fi
done

printf "\n${CYAN}4. Installed Local Coding CLIs${RESET}\n"
detected_clis=()
for bin in codex claude gemini kimi opencode dsh taiyi qodercli qwen cursor-agent codebuddy workbuddy; do
  if command -v "$bin" >/dev/null 2>&1; then
    detected_clis+=("$bin:$(command -v "$bin")")
  fi
done
if [[ ${#detected_clis[@]} -gt 0 ]]; then
  for item in "${detected_clis[@]}"; do
    ok "CLI ${item%%:*} (${item#*:})"
  done
else
  warn "No optional local coding CLIs found in PATH (you can still use local Ollama or cloud BYOK)"
fi

printf "\n${BOLD}Summary:${RESET} ${GREEN}%d passed${RESET}, ${YELLOW}%d warnings${RESET}, ${RED}%d failed${RESET}\n\n" \
  "$PASS_COUNT" "$WARN_COUNT" "$FAIL_COUNT"

printf "Next steps:\n"
printf "  1. Full-stack local dev (Rust + Java + Web):  ${BOLD}make dev${RESET}\n"
printf "  2. Zero-JDK local-only dev (Rust + Web):       ${BOLD}make dev-local${RESET}\n"
printf "  3. Self-hosted Docker Compose:                 ${BOLD}cp .env.example .env && docker compose up --build -d${RESET}\n"

if [[ "$FAIL_COUNT" -gt 0 ]]; then
  exit 1
fi
