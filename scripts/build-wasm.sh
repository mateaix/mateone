#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${ROOT_DIR}/apps/web/src/wasm"

mkdir -p "${OUT_DIR}"

if command -v wasm-pack >/dev/null 2>&1; then
  echo "[mateone] Building mateone-wasm via wasm-pack -> ${OUT_DIR}"
  wasm-pack build "${ROOT_DIR}/rust/crates/wasm" --target bundler --out-dir "${OUT_DIR}"
else
  echo "[mateone] wasm-pack not found; verifying wasm32 cargo check/build if target installed"
  if rustup target list --installed | grep -q '^wasm32-unknown-unknown$'; then
    cargo build --manifest-path "${ROOT_DIR}/rust/Cargo.toml" -p mateone-wasm --target wasm32-unknown-unknown --release
  else
    echo "[mateone] Install wasm target & wasm-pack with:"
    echo "  rustup target add wasm32-unknown-unknown && cargo install wasm-pack"
    cargo check --manifest-path "${ROOT_DIR}/rust/Cargo.toml" -p mateone-wasm
  fi
fi
