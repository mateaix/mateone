#!/usr/bin/env bash
#
# Clean temporary files and build caches left behind by MateOne Desktop packaging.
# Strictly preserves final release installers and SHA256SUMS.txt inside release-artifacts/.
#
# Usage:
#   bash scripts/desktop-clean.sh                # Standard cleanup (preserves node_modules, xwin SDK, Docker image)
#   bash scripts/desktop-clean.sh --dry-run      # Preview what would be removed
#   bash scripts/desktop-clean.sh --deep         # Also remove node_modules, Tauri caches, and Linux builder image
#   bash scripts/desktop-clean.sh --purge-xwin   # Also remove Windows cross-compile SDK cache (~800 MB)
#

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
OUT_DIR="${OUT_DIR:-$ROOT_DIR/release-artifacts}"
DOCKER_CONTEXT_OVERRIDE="${DOCKER_CONTEXT:-}"

DRY_RUN=false
DEEP=false
PURGE_XWIN=false

usage() {
  cat <<'EOF'
Usage: scripts/desktop-clean.sh [options]

Options:
  --dry-run      Show what would be deleted without removing anything.
  --deep         Standard cleanup + node_modules (apps/web, apps/desktop),
                 Tauri caches, and mateone-linux-desktop-builder Docker image.
  --purge-xwin   Also remove ~/Library/Caches/cargo-xwin (Windows SDK cache).
  -h, --help     Show this help message.

Preserved always:
  release-artifacts/* (final installers and SHA256SUMS.txt; temp rw.*.dmg and .DS_Store are cleaned).
EOF
}

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=true ;;
    --deep) DEEP=true ;;
    --purge-xwin) PURGE_XWIN=true ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "[clean] ERROR: Unknown option: $arg" >&2
      usage
      exit 1
      ;;
  esac
done

free_space() {
  df -h "$ROOT_DIR" | awk 'NR==2 {print $4}'
}

human_size() {
  local path="$1"
  if [[ -e "$path" ]]; then
    du -sh "$path" 2>/dev/null | awk '{print $1}'
  else
    echo "0B"
  fi
}

remove_path() {
  local path="$1"
  if [[ ! -e "$path" && ! -L "$path" ]]; then
    return 0
  fi
  local sz
  sz="$(human_size "$path")"
  if [[ "$DRY_RUN" == true ]]; then
    echo "  [dry-run] would remove: $path ($sz)"
  else
    echo "  [remove] $path ($sz)"
    rm -rf "$path"
  fi
}

detect_docker_context() {
  if [[ -n "$DOCKER_CONTEXT_OVERRIDE" ]]; then
    echo "$DOCKER_CONTEXT_OVERRIDE"
    return 0
  fi
  if ! command -v docker >/dev/null 2>&1; then
    return 1
  fi
  local candidate
  for candidate in desktop-linux default; do
    if docker --context "$candidate" info >/dev/null 2>&1; then
      echo "$candidate"
      return 0
    fi
  done
  if docker info >/dev/null 2>&1; then
    docker context show 2>/dev/null || echo ""
    return 0
  fi
  return 1
}

AVAIL_BEFORE="$(free_space)"
echo "[clean] Starting MateOne desktop cleanup (dry_run=$DRY_RUN, deep=$DEEP, purge_xwin=$PURGE_XWIN)"
echo "[clean] Free disk space before: $AVAIL_BEFORE"

# 1. Detach any lingering /Volumes/MateOne* mounts (macOS)
if [[ "$(uname -s)" == "Darwin" && -d /Volumes ]]; then
  shopt -s nullglob
  for vol in /Volumes/MateOne*; do
    if [[ "$DRY_RUN" == true ]]; then
      echo "  [dry-run] would detach volume: $vol"
    else
      echo "  [detach] $vol"
      hdiutil detach -force "$vol" >/dev/null 2>&1 || true
    fi
  done
  shopt -u nullglob
fi

# 2. Standard build outputs & temporary staging directories
remove_path "$ROOT_DIR/apps/desktop/src-tauri/binaries"
remove_path "$ROOT_DIR/apps/desktop/src-tauri/gen"
remove_path "$ROOT_DIR/apps/desktop/src-tauri/target"
remove_path "$ROOT_DIR/rust/target"
remove_path "$ROOT_DIR/apps/web/dist"

# 3. Temporary rw.*.dmg and .DS_Store files
for base in "$OUT_DIR" "$ROOT_DIR/apps/desktop"; do
  if [[ -d "$base" ]]; then
    while IFS= read -r -d '' f; do
      remove_path "$f"
    done < <(find "$base" -maxdepth 3 \( -name 'rw.*.dmg' -o -name '.DS_Store' \) -print0 2>/dev/null || true)
  fi
done

# 4. Temporary /tmp/mateone-desktop-* staging directories
shopt -s nullglob
for tmp_item in /tmp/mateone-desktop-*; do
  remove_path "$tmp_item"
done
shopt -u nullglob

# 5. Docker stopped build containers & dangling builder cache
if DOCKER_CTX="$(detect_docker_context 2>/dev/null)"; then
  docker_cmd=(docker)
  [[ -n "$DOCKER_CTX" ]] && docker_cmd=(docker --context "$DOCKER_CTX")

  map_ids="$("${docker_cmd[@]}" ps -a --filter "name=mateone-desktop-linux-build-" --format '{{.ID}}' 2>/dev/null || true)"
  if [[ -n "$map_ids" ]]; then
    while IFS= read -r cid; do
      [[ -z "$cid" ]] && continue
      if [[ "$DRY_RUN" == true ]]; then
        echo "  [dry-run] would remove Docker container: $cid"
      else
        echo "  [docker] removing container: $cid"
        "${docker_cmd[@]}" rm -f "$cid" >/dev/null 2>&1 || true
      fi
    done <<< "$map_ids"
  fi

  if [[ "$DRY_RUN" == true ]]; then
    echo "  [dry-run] would prune dangling Docker builder cache (label=mateone-desktop-builder)"
  else
    "${docker_cmd[@]}" builder prune -f --filter "label=app=mateone-desktop-builder" >/dev/null 2>&1 || true
    "${docker_cmd[@]}" image prune -f --filter "label=app=mateone-desktop-builder" >/dev/null 2>&1 || true
  fi

  if [[ "$DEEP" == true ]]; then
    if "${docker_cmd[@]}" image inspect mateone-linux-desktop-builder:latest >/dev/null 2>&1; then
      if [[ "$DRY_RUN" == true ]]; then
        echo "  [dry-run] would remove Docker image: mateone-linux-desktop-builder:latest (context: ${DOCKER_CTX:-current})"
      else
        echo "  [docker] removing image: mateone-linux-desktop-builder:latest (context: ${DOCKER_CTX:-current})"
        "${docker_cmd[@]}" rmi -f mateone-linux-desktop-builder:latest >/dev/null 2>&1 || true
      fi
    fi
  fi
fi

# 6. Deep cleanup targets
if [[ "$DEEP" == true ]]; then
  remove_path "$ROOT_DIR/apps/desktop/node_modules"
  remove_path "$ROOT_DIR/apps/web/node_modules"
  remove_path "$HOME/Library/Caches/tauri"
  remove_path "$HOME/.cache/tauri"
fi

# 7. Optional Windows xwin SDK cache purge
if [[ "$PURGE_XWIN" == true ]]; then
  remove_path "$HOME/Library/Caches/cargo-xwin"
fi

AVAIL_AFTER="$(free_space)"
echo "[clean] Free disk space after:  $AVAIL_AFTER (was $AVAIL_BEFORE)"

if [[ -d "$OUT_DIR" ]]; then
  echo "[clean] Preserved release artifacts in $OUT_DIR:"
  ls -lh "$OUT_DIR" || true
fi
