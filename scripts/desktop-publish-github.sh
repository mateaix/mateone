#!/usr/bin/env bash
#
# Publish MateOne Desktop release artifacts to GitHub Releases (and optionally Gitee Releases).
# Modeled after mateclaw-desktop/scripts/publish-github.sh.
#
# Prerequisites:
#   - gh CLI installed and authenticated (gh auth login or GH_TOKEN)
#   - Verified release artifacts in release-artifacts/ (run scripts/desktop-release.sh first)
#   - Optional: GITEE_TOKEN for creating/uploading Gitee Releases via API v5
#
# Usage:
#   bash scripts/desktop-publish-github.sh                          # Publish v{version} to GitHub Releases
#   bash scripts/desktop-publish-github.sh --draft                  # Create draft release
#   bash scripts/desktop-publish-github.sh --tag=v0.1.0 --notes-lang=en
#   bash scripts/desktop-publish-github.sh --push-tags              # Tag HEAD (if absent) & push main + tag to origin/github/gitee
#   bash scripts/desktop-publish-github.sh --proxy                  # Route uploads via 127.0.0.1:7890
#   bash scripts/desktop-publish-github.sh --retry                  # Replace existing GitHub release for tag
#   bash scripts/desktop-publish-github.sh --dry-run                # Verify artifacts, checksums, and notes without uploading
#

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DESKTOP_DIR="$ROOT_DIR/apps/desktop"
TAURI_DIR="$DESKTOP_DIR/src-tauri"
OUT_DIR="${OUT_DIR:-$ROOT_DIR/release-artifacts}"

DRAFT=""
CUSTOM_TAG=""
GITHUB_REPO_OVERRIDE=""
USE_PROXY=false
PROXY_ADDR="127.0.0.1:7890"
RETRY=false
NOTES_FILE_OVERRIDE=""
NOTES_LANG="en"
PUSH_TAGS=false
NO_GITEE=false
GITEE_ONLY=false
SKIP_CHECKSUM=false
DRY_RUN=false

usage() {
  cat <<'EOF'
Usage: scripts/desktop-publish-github.sh [options]

Options:
  --draft                Create GitHub release as a draft.
  --tag=vX.Y.Z           Custom release tag (default: v{version} from tauri.conf.json).
  --repo=owner/repo      Target GitHub repository (auto-detected from github/origin remote).
  --out-dir=<path>       Release artifacts directory (default: <repo>/release-artifacts).
  --proxy                Use proxy 127.0.0.1:7890 for uploading.
  --proxy=host:port      Use custom proxy address for uploading.
  --retry                Delete existing GitHub release for this tag before re-creating.
  --notes-file=<path>    Explicit markdown file for release notes (highest priority).
  --notes-lang=en|zh|zh-CN
                         Preferred language for curated notes (default: en).
  --push-tags            Create annotated tag (if absent) and push main + tag to
                         github, gitee (unless --no-gitee), and origin.
  --no-gitee             Skip Gitee git push and Gitee Release API upload.
  --gitee-only           Skip GitHub Release; publish only to Gitee Releases via API v5.
  --skip-checksum        Skip SHA256SUMS.txt verification before upload.
  --dry-run              Verify artifacts, checksums, and release notes without publishing.
  -h, --help             Show this help message.

Release notes resolution order:
  1. --notes-file=<path>
  2. docs/releases/<lang>/<VERSION>.md
  3. docs/releases/<other-lang>/<VERSION>.md
  4. Annotated git tag message
  5. Tagged commit message body
  6. GitHub --generate-notes

Environment variables (auto-loaded from apps/desktop/.env without overriding shell env):
  GH_TOKEN               Optional GitHub token (otherwise uses `gh auth` session).
  GITEE_TOKEN            Optional Gitee API token to create a Gitee Release and attach assets.
  GITEE_REPO             Optional Gitee owner/repo override (defaults to git remote `gitee`).
EOF
}

for arg in "$@"; do
  case "$arg" in
    --draft) DRAFT="--draft" ;;
    --tag=*) CUSTOM_TAG="${arg#--tag=}" ;;
    --repo=*) GITHUB_REPO_OVERRIDE="${arg#--repo=}" ;;
    --out-dir=*) OUT_DIR="${arg#--out-dir=}" ;;
    --proxy) USE_PROXY=true ;;
    --proxy=*) USE_PROXY=true; PROXY_ADDR="${arg#--proxy=}" ;;
    --retry) RETRY=true ;;
    --notes-file=*) NOTES_FILE_OVERRIDE="${arg#--notes-file=}" ;;
    --notes-lang=*) NOTES_LANG="${arg#--notes-lang=}" ;;
    --push-tags) PUSH_TAGS=true ;;
    --no-gitee) NO_GITEE=true ;;
    --gitee-only) GITEE_ONLY=true ;;
    --skip-checksum) SKIP_CHECKSUM=true ;;
    --dry-run) DRY_RUN=true ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "[publish] ERROR: Unknown option: $arg" >&2
      usage
      exit 1
      ;;
  esac
done

case "$NOTES_LANG" in
  en) NOTES_LANG_DIR="en"; NOTES_LANG_OTHER="zh-CN" ;;
  zh|zh-CN) NOTES_LANG_DIR="zh-CN"; NOTES_LANG_OTHER="en" ;;
  *)
    echo "[publish] ERROR: --notes-lang must be en, zh, or zh-CN (got: $NOTES_LANG)" >&2
    exit 1
    ;;
esac

# Auto-load local apps/desktop/.env if present (portable bash 3.2/5.x, never overrides shell env)
ENV_FILE="$DESKTOP_DIR/.env"
if [[ -f "$ENV_FILE" ]]; then
  while IFS= read -r raw_line || [[ -n "$raw_line" ]]; do
    line="${raw_line#"${raw_line%%[![:space:]]*}"}"
    [[ -z "$line" || "$line" == \#* ]] && continue
    [[ "$line" == export\ * ]] && line="${line#export }"
    if [[ "$line" =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]]; then
      key="${BASH_REMATCH[1]}"
      val="${BASH_REMATCH[2]}"
      val="${val%"${val##*[![:space:]]}"}"
      if [[ "$val" == \"*\" && "${#val}" -ge 2 ]]; then
        val="${val#\"}"
        val="${val%\"}"
      elif [[ "$val" == \'*\' && "${#val}" -ge 2 ]]; then
        val="${val#\'}"
        val="${val%\'}"
      fi
      if [[ -z "${!key+x}" && -n "$val" ]]; then
        export "$key=$val"
      fi
    fi
  done < "$ENV_FILE"
fi

if [[ "$USE_PROXY" == true ]]; then
  export https_proxy="http://${PROXY_ADDR}"
  export http_proxy="http://${PROXY_ADDR}"
  export HTTPS_PROXY="http://${PROXY_ADDR}"
  export HTTP_PROXY="http://${PROXY_ADDR}"
  echo "[publish] Proxy enabled: ${PROXY_ADDR}"
fi

parse_repo_slug() {
  local url="$1"
  python3 - "$url" <<'PY'
import re, sys
url = sys.argv[1].strip()
m = re.search(r'(?:github|gitee)\.com[:/]([^/]+/[^/]+?)(?:\.git)?$', url)
print(m.group(1) if m else "")
PY
}

VERSION="$(node -e "const fs=require('fs'); console.log(JSON.parse(fs.readFileSync(process.argv[1],'utf8')).version);" "$TAURI_DIR/tauri.conf.json")"
TAG="${CUSTOM_TAG:-v${VERSION}}"

GITHUB_REPO="$GITHUB_REPO_OVERRIDE"
if [[ -z "$GITHUB_REPO" ]]; then
  for r in github origin; do
    if remote_url="$(git -C "$ROOT_DIR" remote get-url "$r" 2>/dev/null)"; then
      if [[ "$remote_url" == *"github.com"* ]]; then
        GITHUB_REPO="$(parse_repo_slug "$remote_url")"
        [[ -n "$GITHUB_REPO" ]] && break
      fi
    fi
  done
fi
GITHUB_REPO="${GITHUB_REPO:-mateaix/mateone}"

GITEE_REPO="${GITEE_REPO:-}"
if [[ -z "$GITEE_REPO" ]]; then
  if gitee_url="$(git -C "$ROOT_DIR" remote get-url gitee 2>/dev/null)"; then
    GITEE_REPO="$(parse_repo_slug "$gitee_url")"
  fi
fi

if [[ "$GITEE_ONLY" == true && "$NO_GITEE" == true ]]; then
  echo "[publish] ERROR: --gitee-only and --no-gitee cannot be used together." >&2
  exit 1
fi

echo "╔══════════════════════════════════════════════════════════════╗"
echo "║        MateOne Desktop — Release Publisher (GH/Gitee)        ║"
echo "╚══════════════════════════════════════════════════════════════╝"
echo "  Version:     $VERSION"
echo "  Tag:         $TAG"
echo "  GitHub repo: $GITHUB_REPO"
if [[ "$NO_GITEE" == false && -n "$GITEE_REPO" ]]; then
  echo "  Gitee repo:  $GITEE_REPO"
fi
echo "  Mode:        ${DRAFT:-release} (dry_run=$DRY_RUN, retry=$RETRY, push_tags=$PUSH_TAGS, gitee_only=$GITEE_ONLY)"
echo "  Out dir:     $OUT_DIR"
echo ""

# ─── Collect & verify artifacts ─────────────────────────────────────────────
if [[ ! -d "$OUT_DIR" ]]; then
  echo "[publish] ERROR: Artifacts directory not found: $OUT_DIR" >&2
  echo "  Run: bash scripts/desktop-release.sh --all" >&2
  exit 1
fi
OUT_DIR="$(cd "$OUT_DIR" && pwd)"

ARTIFACTS=()
shopt -s nullglob
for f in \
  "$OUT_DIR"/MateOne_"${VERSION}"_*.dmg \
  "$OUT_DIR"/MateOne_"${VERSION}"_*.exe \
  "$OUT_DIR"/MateOne_"${VERSION}"_*.deb \
  "$OUT_DIR"/MateOne-"${VERSION}"-*.rpm \
  "$OUT_DIR"/MateOne_"${VERSION}"_*.AppImage \
  "$OUT_DIR"/MateOne_"${VERSION}"_*.app.tar.gz \
  "$OUT_DIR"/MateOne_"${VERSION}"_*.sig \
  "$OUT_DIR"/latest.json; do
  [[ -f "$f" ]] && ARTIFACTS+=("$f")
done
shopt -u nullglob

if [[ "${#ARTIFACTS[@]}" -eq 0 ]]; then
  echo "[publish] ERROR: No MateOne ${VERSION} installers found in $OUT_DIR." >&2
  exit 1
fi

SUMS_FILE="$OUT_DIR/SHA256SUMS.txt"
if [[ -f "$SUMS_FILE" ]]; then
  if [[ "$SKIP_CHECKSUM" == false ]]; then
    echo "[publish] Verifying SHA256SUMS.txt..."
    if command -v shasum >/dev/null 2>&1; then
      (cd "$OUT_DIR" && shasum -a 256 -c SHA256SUMS.txt)
    elif command -v sha256sum >/dev/null 2>&1; then
      (cd "$OUT_DIR" && sha256sum -c SHA256SUMS.txt)
    else
      echo "[publish] ERROR: Neither shasum nor sha256sum available." >&2
      exit 1
    fi
    echo ""
  fi
  ARTIFACTS+=("$SUMS_FILE")
elif [[ "$SKIP_CHECKSUM" == false ]]; then
  echo "[publish] ERROR: $SUMS_FILE is missing (pass --skip-checksum to bypass)." >&2
  exit 1
fi

TOTAL_BYTES=0
echo "[publish] Artifacts to upload:"
for f in "${ARTIFACTS[@]}"; do
  sz_bytes="$(stat -f%z "$f" 2>/dev/null || stat -c%s "$f" 2>/dev/null || echo 0)"
  sz_human="$(du -h "$f" | cut -f1 | tr -d ' ')"
  TOTAL_BYTES=$((TOTAL_BYTES + sz_bytes))
  echo "  • $(basename "$f") ($sz_human)"
done
TOTAL_HUMAN="$(awk -v b="$TOTAL_BYTES" 'BEGIN {
  if (b >= 1073741824) printf "%.2f GiB", b/1073741824;
  else if (b >= 1048576) printf "%.1f MiB", b/1048576;
  else printf "%.1f KiB", b/1024;
}')"
echo "  Total: $TOTAL_HUMAN (${#ARTIFACTS[@]} files)"
echo ""

# ─── Resolve release notes ──────────────────────────────────────────────────
NOTES_FILE="$(mktemp /tmp/mateone-release-notes-XXXXXX.md)"
trap 'rm -f "$NOTES_FILE"' EXIT

NOTES_PRIMARY="$ROOT_DIR/docs/releases/${NOTES_LANG_DIR}/${VERSION}.md"
NOTES_FALLBACK="$ROOT_DIR/docs/releases/${NOTES_LANG_OTHER}/${VERSION}.md"
NOTES_SOURCE=""

if [[ -n "$NOTES_FILE_OVERRIDE" ]]; then
  if [[ ! -f "$NOTES_FILE_OVERRIDE" ]]; then
    echo "[publish] ERROR: --notes-file not found: $NOTES_FILE_OVERRIDE" >&2
    exit 1
  fi
  cat "$NOTES_FILE_OVERRIDE" > "$NOTES_FILE"
  NOTES_SOURCE="$NOTES_FILE_OVERRIDE"
elif [[ -f "$NOTES_PRIMARY" ]]; then
  cat "$NOTES_PRIMARY" > "$NOTES_FILE"
  NOTES_SOURCE="docs/releases/${NOTES_LANG_DIR}/${VERSION}.md"
elif [[ -f "$NOTES_FALLBACK" ]]; then
  cat "$NOTES_FALLBACK" > "$NOTES_FILE"
  NOTES_SOURCE="docs/releases/${NOTES_LANG_OTHER}/${VERSION}.md"
else
  TAG_MSG="$(git -C "$ROOT_DIR" tag -l --format='%(contents)' "$TAG" 2>/dev/null | sed '/^$/d' || true)"
  if [[ -n "$TAG_MSG" && "$(printf '%s\n' "$TAG_MSG" | wc -l)" -gt 2 ]]; then
    printf '%s\n' "$TAG_MSG" > "$NOTES_FILE"
    NOTES_SOURCE="git tag annotation ($TAG)"
  else
    COMMIT_MSG="$(git -C "$ROOT_DIR" log -1 --format='%B' "$TAG" 2>/dev/null | tail -n +2 | sed '/^$/d' || true)"
    if [[ -n "$COMMIT_MSG" ]]; then
      printf '%s\n' "$COMMIT_MSG" > "$NOTES_FILE"
      NOTES_SOURCE="commit message ($TAG)"
    else
      NOTES_SOURCE="GitHub auto-generated notes (--generate-notes)"
    fi
  fi
fi

echo "[publish] Release notes source: $NOTES_SOURCE"
echo ""

# ─── Optional dry-run exit ──────────────────────────────────────────────────
if [[ "$DRY_RUN" == true ]]; then
  echo "[publish] Dry-run complete. No tags pushed and no releases created."
  exit 0
fi

# ─── Optional git tag + multi-remote push ───────────────────────────────────
if [[ "$PUSH_TAGS" == true ]]; then
  if ! git -C "$ROOT_DIR" rev-parse -q --verify "refs/tags/$TAG" >/dev/null; then
    echo "[publish] Creating annotated tag $TAG on HEAD..."
    git -C "$ROOT_DIR" tag -a "$TAG" -m "MateOne $TAG"
  fi
  for remote in github gitee origin; do
    if [[ "$remote" == "gitee" && "$NO_GITEE" == true ]]; then
      echo "[publish] Skipping gitee push (--no-gitee)."
      continue
    fi
    if git -C "$ROOT_DIR" remote get-url "$remote" >/dev/null 2>&1; then
      echo "[publish] Pushing main and $TAG to $remote..."
      git -C "$ROOT_DIR" push "$remote" main "$TAG"
    fi
  done
  echo ""
fi

# ─── GitHub Release ─────────────────────────────────────────────────────────
if [[ "$GITEE_ONLY" == false ]]; then
  command -v gh >/dev/null 2>&1 || { echo "[publish] ERROR: gh CLI not found." >&2; exit 1; }
  gh auth status >/dev/null 2>&1 || { echo "[publish] ERROR: gh not authenticated. Run: gh auth login" >&2; exit 1; }

  if [[ "$RETRY" == true ]]; then
    echo "[publish] Checking for existing GitHub release $TAG on $GITHUB_REPO..."
    if gh release view "$TAG" --repo "$GITHUB_REPO" >/dev/null 2>&1; then
      echo "[publish] Deleting existing GitHub release $TAG..."
      gh release delete "$TAG" --repo "$GITHUB_REPO" --yes
    fi
  fi

  echo "[publish] Creating GitHub Release $TAG on $GITHUB_REPO..."
  GH_CREATE_ARGS=(
    release create "$TAG"
    --repo "$GITHUB_REPO"
    --title "MateOne ${TAG}"
  )
  [[ -n "$DRAFT" ]] && GH_CREATE_ARGS+=("$DRAFT")
  if [[ -s "$NOTES_FILE" ]]; then
    GH_CREATE_ARGS+=(--notes-file "$NOTES_FILE")
  else
    GH_CREATE_ARGS+=(--generate-notes)
  fi

  gh "${GH_CREATE_ARGS[@]}" "${ARTIFACTS[@]}"

  echo ""
  echo "[publish] GitHub Release published:"
  gh release view "$TAG" --repo "$GITHUB_REPO" --json url -q '.url'
else
  echo "[publish] Skipping GitHub Release (--gitee-only)."
fi

# ─── Optional Gitee Release API sync ────────────────────────────────────────
if [[ "$NO_GITEE" == false && -n "$GITEE_REPO" ]]; then
  echo ""
  if [[ -n "${GITEE_TOKEN:-}" ]]; then
    echo "[publish] Publishing Gitee Release $TAG on $GITEE_REPO via API v5..."
    if [[ "$RETRY" == true ]]; then
      EXIST_RESP="$(curl -sS -w "\n%{http_code}" \
        "https://gitee.com/api/v5/repos/${GITEE_REPO}/releases/tags/${TAG}?access_token=${GITEE_TOKEN}" || true)"
      EXIST_CODE="$(printf '%s' "$EXIST_RESP" | tail -n 1)"
      EXIST_JSON="$(printf '%s' "$EXIST_RESP" | sed '$d')"
      if [[ "$EXIST_CODE" -ge 200 && "$EXIST_CODE" -lt 300 ]]; then
        EXIST_ID="$(printf '%s' "$EXIST_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("id",""))' 2>/dev/null || true)"
        if [[ -n "$EXIST_ID" ]]; then
          echo "[publish] Deleting existing Gitee release $TAG (id=$EXIST_ID)..."
          curl -fsS -X DELETE \
            "https://gitee.com/api/v5/repos/${GITEE_REPO}/releases/${EXIST_ID}?access_token=${GITEE_TOKEN}" >/dev/null
        fi
      fi
    fi

    RELEASE_BODY=""
    if [[ -s "$NOTES_FILE" ]]; then
      RELEASE_BODY="$(cat "$NOTES_FILE")"
    else
      RELEASE_BODY="MateOne ${TAG} release. See https://github.com/${GITHUB_REPO}/releases/tag/${TAG}"
    fi
    PAYLOAD="$(python3 - "$TAG" "MateOne ${TAG}" "$RELEASE_BODY" "$GITEE_TOKEN" <<'PY'
import json, sys
tag, name, body, token = sys.argv[1:5]
print(json.dumps({
    "access_token": token,
    "tag_name": tag,
    "name": name,
    "body": body,
    "prerelease": False,
    "target_commitish": "main",
}))
PY
)"
    RESP="$(curl -sS -w "\n%{http_code}" -X POST \
      "https://gitee.com/api/v5/repos/${GITEE_REPO}/releases" \
      -H "Content-Type: application/json" \
      -d "$PAYLOAD")"
    HTTP_CODE="$(printf '%s' "$RESP" | tail -n 1)"
    BODY_JSON="$(printf '%s' "$RESP" | sed '$d')"
    if [[ "$HTTP_CODE" -ge 200 && "$HTTP_CODE" -lt 300 ]]; then
      RELEASE_ID="$(printf '%s' "$BODY_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("id",""))' 2>/dev/null || true)"
      echo "[publish] Gitee Release created (id=${RELEASE_ID:-unknown}): https://gitee.com/${GITEE_REPO}/releases/tag/${TAG}"
      if [[ -n "$RELEASE_ID" ]]; then
        for f in "${ARTIFACTS[@]}"; do
          echo "  → Uploading to Gitee: $(basename "$f")"
          curl -fsS -X POST \
            "https://gitee.com/api/v5/repos/${GITEE_REPO}/releases/${RELEASE_ID}/attach_files" \
            -F "access_token=${GITEE_TOKEN}" \
            -F "file=@${f}" >/dev/null
        done
        echo "[publish] All ${#ARTIFACTS[@]} assets uploaded to Gitee Release."
      fi
    else
      echo "[publish] ERROR: Gitee Release API returned HTTP $HTTP_CODE." >&2
      echo "  (If the release already exists, re-run with --retry or manage it at https://gitee.com/${GITEE_REPO}/releases)" >&2
      if [[ "$GITEE_ONLY" == true ]]; then
        exit 1
      fi
    fi
  elif [[ "$GITEE_ONLY" == true ]]; then
    echo "[publish] ERROR: --gitee-only requires GITEE_TOKEN to be set in environment or apps/desktop/.env." >&2
    exit 1
  else
    echo "[publish] Note: GITEE_TOKEN is not set; skipping Gitee Release API asset upload."
    echo "  Git branch & tag sync: https://gitee.com/${GITEE_REPO}/releases/tag/${TAG}"
    echo "  To attach installers automatically next time, export GITEE_TOKEN (personal access token) or add it to apps/desktop/.env."
  fi
elif [[ "$GITEE_ONLY" == true ]]; then
  echo "[publish] ERROR: --gitee-only could not determine GITEE_REPO." >&2
  exit 1
fi
