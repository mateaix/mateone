#!/usr/bin/env bash
#
# Notarize, staple, and Gatekeeper-verify MateOne macOS release artifacts.
#
# Authentication modes (checked in order):
#   1. APPLE_NOTARY_PROFILE                      (recommended: keychain profile from `xcrun notarytool store-credentials`)
#   2. APPLE_API_KEY + APPLE_API_ISSUER + APPLE_API_KEY_PATH   (App Store Connect API key)
#   3. APPLE_ID + (APPLE_PASSWORD | APPLE_APP_SPECIFIC_PASSWORD) + APPLE_TEAM_ID
#      (compatible with MateClaw's APPLE_APP_SPECIFIC_PASSWORD naming; TEAM_ID auto-detected from local cert if omitted)
#
# Usage:
#   bash scripts/desktop-notarize-macos.sh
#   bash scripts/desktop-notarize-macos.sh release-artifacts/MateOne_0.1.0_aarch64.dmg release-artifacts/MateOne_0.1.0_x64.dmg
#   APPLE_NOTARY_PROFILE=mateone-notarize bash scripts/desktop-notarize-macos.sh
#

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
OUT_DIR="${OUT_DIR:-$ROOT_DIR/release-artifacts}"

TMP_FILES=()
cleanup() {
  local f
  for f in "${TMP_FILES[@]:-}"; do
    [[ -n "$f" && -e "$f" ]] && rm -rf "$f" || true
  done
}
trap cleanup EXIT

usage() {
  cat <<'EOF'
Usage: scripts/desktop-notarize-macos.sh [options] [artifact...]

Arguments:
  artifact   One or more .dmg, .app, or .zip paths.
             Defaults to release-artifacts/MateOne_*_aarch64.dmg and release-artifacts/MateOne_*_x64.dmg.

Options:
  -h, --help Show this help message.

Environment variables (choose one auth mode):
  1. Keychain profile (recommended):
       APPLE_NOTARY_PROFILE="mateone-notarize"
  2. App Store Connect API Key:
       APPLE_API_KEY="KEY_ID"
       APPLE_API_ISSUER="ISSUER_UUID"
       APPLE_API_KEY_PATH="/path/to/AuthKey_KEY_ID.p8"
  3. Apple ID + App-Specific Password:
       APPLE_ID="you@example.com"
       APPLE_APP_SPECIFIC_PASSWORD="xxxx-xxxx-xxxx-xxxx"   # or APPLE_PASSWORD
       APPLE_TEAM_ID="TEAMID1234"                         # optional if Developer ID cert is in local keychain
EOF
}

TARGETS=()
for arg in "$@"; do
  case "$arg" in
    -h|--help)
      usage
      exit 0
      ;;
    *)
      TARGETS+=("$arg")
      ;;
  esac
done

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "[notarize] ERROR: macOS notarization requires Darwin host." >&2
  exit 1
fi

if ! command -v xcrun >/dev/null 2>&1; then
  echo "[notarize] ERROR: xcrun not found. Install Xcode Command Line Tools." >&2
  exit 1
fi

if [[ "${#TARGETS[@]}" -eq 0 ]]; then
  shopt -s nullglob
  TARGETS=("$OUT_DIR"/MateOne_*_aarch64.dmg "$OUT_DIR"/MateOne_*_x64.dmg)
  shopt -u nullglob
fi

if [[ "${#TARGETS[@]}" -eq 0 ]]; then
  echo "[notarize] ERROR: No macOS artifacts found to notarize in $OUT_DIR." >&2
  exit 1
fi

# Auto-load local apps/desktop/.env if present (without overriding existing shell env vars)
ENV_FILE="$ROOT_DIR/apps/desktop/.env"
if [[ -f "$ENV_FILE" ]]; then
  while IFS= read -r raw_line || [[ -n "$raw_line" ]]; do
    line="${raw_line#"${raw_line%%[![:space:]]*}"}"
    [[ -z "$line" || "$line" == \#* ]] && continue
    [[ "$line" == export\ * ]] && line="${line#export }"
    if [[ "$line" =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]]; then
      key="${BASH_REMATCH[1]}"
      val="${BASH_REMATCH[2]}"
      # Trim trailing whitespace
      val="${val%"${val##*[![:space:]]}"}"
      # Strip optional matching surrounding quotes (portable across bash 3.2 and 5.x)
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

# Resolve authentication arguments
AUTH_ARGS=()
AUTH_DESC=""

if [[ -n "${APPLE_NOTARY_PROFILE:-}" ]]; then
  AUTH_ARGS=(--keychain-profile "$APPLE_NOTARY_PROFILE")
  AUTH_DESC="keychain profile ($APPLE_NOTARY_PROFILE)"
elif [[ -n "${APPLE_API_KEY:-}" && -n "${APPLE_API_ISSUER:-}" && -n "${APPLE_API_KEY_PATH:-}" ]]; then
  if [[ ! -f "$APPLE_API_KEY_PATH" ]]; then
    echo "[notarize] ERROR: APPLE_API_KEY_PATH does not exist: $APPLE_API_KEY_PATH" >&2
    exit 1
  fi
  AUTH_ARGS=(--key "$APPLE_API_KEY_PATH" --key-id "$APPLE_API_KEY" --issuer "$APPLE_API_ISSUER")
  AUTH_DESC="App Store Connect API Key ($APPLE_API_KEY)"
else
  APPLE_PASS="${APPLE_PASSWORD:-${APPLE_APP_SPECIFIC_PASSWORD:-}}"
  TEAM_ID="${APPLE_TEAM_ID:-}"
  if [[ -n "${APPLE_ID:-}" && -n "$APPLE_PASS" ]]; then
    if [[ -z "$TEAM_ID" ]]; then
      local_ident="$(security find-identity -v -p codesigning 2>/dev/null | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -n 1 || true)"
      if [[ "$local_ident" =~ \(([A-Z0-9]{10})\)$ ]]; then
        TEAM_ID="${BASH_REMATCH[1]}"
        echo "[notarize] Auto-detected APPLE_TEAM_ID=$TEAM_ID from local certificate."
      fi
    fi
    if [[ -z "$TEAM_ID" ]]; then
      echo "[notarize] ERROR: APPLE_TEAM_ID is required when using APPLE_ID authentication." >&2
      exit 1
    fi
    AUTH_ARGS=(--apple-id "$APPLE_ID" --password "$APPLE_PASS" --team-id "$TEAM_ID")
    AUTH_DESC="Apple ID ($APPLE_ID / team $TEAM_ID)"
  fi
fi

if [[ "${#AUTH_ARGS[@]}" -eq 0 ]]; then
  echo "[notarize] ERROR: Missing Apple notarization credentials." >&2
  echo "  Set APPLE_NOTARY_PROFILE, or APPLE_API_KEY/APPLE_API_ISSUER/APPLE_API_KEY_PATH," >&2
  echo "  or APPLE_ID + APPLE_APP_SPECIFIC_PASSWORD (or APPLE_PASSWORD) + APPLE_TEAM_ID." >&2
  exit 1
fi

echo "[notarize] Using authentication: $AUTH_DESC"

submit_and_check() {
  local submit_file="$1"
  local json_out
  echo "[notarize] Submitting: $submit_file"
  set +e
  json_out="$(xcrun notarytool submit "$submit_file" "${AUTH_ARGS[@]}" --wait --output-format json 2>&1)"
  local rc=$?
  set -e

  echo "$json_out"
  local sub_id status
  sub_id="$(printf '%s' "$json_out" | python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d.get("id",""))' 2>/dev/null || true)"
  status="$(printf '%s' "$json_out" | python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d.get("status",""))' 2>/dev/null || true)"

  if [[ "$rc" -ne 0 || "$status" != "Accepted" ]]; then
    echo "[notarize] ERROR: Notarization failed (exit=$rc, status=${status:-unknown})." >&2
    if [[ -n "$sub_id" ]]; then
      echo "[notarize] Inspect Apple's log with:" >&2
      echo "  xcrun notarytool log $sub_id <auth-flags>" >&2
    fi
    return 1
  fi
  echo "[notarize] Accepted (submission id: ${sub_id:-unknown})."
}

for target in "${TARGETS[@]}"; do
  if [[ ! -e "$target" ]]; then
    echo "[notarize] ERROR: Target does not exist: $target" >&2
    exit 1
  fi

  case "$target" in
    *.dmg)
      echo "[notarize] === DMG: $target ==="
      codesign --verify --strict --verbose=2 "$target"
      submit_and_check "$target"
      echo "[notarize] Stapling ticket to DMG..."
      xcrun stapler staple "$target"
      xcrun stapler validate "$target"
      echo "[notarize] Gatekeeper check (spctl)..."
      spctl --assess --type open --context context:primary-signature --verbose=4 "$target"
      ;;
    *.app)
      echo "[notarize] === APP: $target ==="
      codesign --verify --deep --strict --verbose=2 "$target"
      tmp_zip="$(mktemp -u /tmp/mateone-desktop-notarize-XXXXXX).zip"
      TMP_FILES+=("$tmp_zip")
      echo "[notarize] Zipping .app for submission: $tmp_zip"
      ditto -c -k --keepParent "$target" "$tmp_zip"
      submit_and_check "$tmp_zip"
      echo "[notarize] Stapling ticket to APP..."
      xcrun stapler staple "$target"
      xcrun stapler validate "$target"
      echo "[notarize] Gatekeeper check (spctl)..."
      spctl --assess --type execute --verbose=4 "$target"
      ;;
    *.zip)
      echo "[notarize] === ZIP: $target ==="
      submit_and_check "$target"
      echo "[notarize] Note: .zip cannot be stapled directly; staple the extracted .app or corresponding .dmg."
      ;;
    *)
      echo "[notarize] ERROR: Unsupported artifact type (expected .dmg, .app, or .zip): $target" >&2
      exit 1
      ;;
  esac
done

if [[ -f "$OUT_DIR/SHA256SUMS.txt" ]]; then
  updated_sums=false
  for target in "${TARGETS[@]}"; do
    case "$target" in
      *.dmg)
        t_dir="$(cd "$(dirname "$target")" && pwd)"
        if [[ "$t_dir" == "$(cd "$OUT_DIR" && pwd)" ]]; then
          updated_sums=true
          break
        fi
        ;;
    esac
  done
  if [[ "$updated_sums" == true ]]; then
    echo "[notarize] Refreshing $OUT_DIR/SHA256SUMS.txt after stapling..."
    (
      cd "$OUT_DIR"
      shopt -s nullglob
      sum_files=(MateOne_*.dmg MateOne_*.exe MateOne_*.deb MateOne-*.rpm MateOne_*.AppImage)
      shopt -u nullglob
      if [[ "${#sum_files[@]}" -gt 0 ]]; then
        LC_ALL=C printf '%s\n' "${sum_files[@]}" | sort -u | while IFS= read -r fname; do
          [[ -f "$fname" ]] || continue
          if command -v shasum >/dev/null 2>&1; then
            shasum -a 256 "$fname"
          else
            sha256sum "$fname"
          fi
        done > SHA256SUMS.txt
      fi
    )
  fi
fi

echo "[notarize] All targets notarized and verified successfully."
