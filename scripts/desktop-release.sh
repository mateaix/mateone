#!/usr/bin/env bash
#
# MateOne Desktop Release Packaging Script (macOS, Windows, Linux).
#
# Stages:
#   0. Preflight & version lock check (reads version from tauri.conf.json)
#   1. Ensure Web & Desktop JS dependencies are installed
#   2. macOS formal Developer ID signed builds (aarch64-apple-darwin, x86_64-apple-darwin)
#   3. Windows x64 NSIS build (x86_64-pc-windows-msvc via cargo-xwin + makensis on macOS/Linux, native cargo on Windows)
#   4. Linux x64 build (x86_64-unknown-linux-gnu via isolated linux/amd64 Docker builder on macOS, native on Linux)
#   5. Generate SHA256SUMS.txt & summary table
#   6. Clean temporary files and build caches (scripts/desktop-clean.sh)
#
# Usage:
#   bash scripts/desktop-release.sh --all
#   bash scripts/desktop-release.sh --mac --mac-arch arm64
#   bash scripts/desktop-release.sh --win
#   bash scripts/desktop-release.sh --linux --linux-bundles deb,rpm
#   bash scripts/desktop-release.sh --all --notarize
#   bash scripts/desktop-release.sh --clean-only
#

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DESKTOP_DIR="$ROOT_DIR/apps/desktop"
TAURI_DIR="$DESKTOP_DIR/src-tauri"
WEB_DIR="$ROOT_DIR/apps/web"
RUST_DIR="$ROOT_DIR/rust"

BUILD_MAC=false
BUILD_WIN=false
BUILD_LINUX=false
PLATFORM_EXPLICIT=false
MAC_ARCH="all"
LINUX_BUNDLES="${LINUX_BUNDLES:-}"
OUT_DIR="${OUT_DIR:-$ROOT_DIR/release-artifacts}"
DOCKER_CONTEXT_OVERRIDE="${DOCKER_CONTEXT:-}"
ALLOW_UNSIGNED=false
REQUIRE_NOTARIZE=false
KEEP_CACHE=false
DEEP_CLEAN=false
CLEAN_ONLY=false

usage() {
  cat <<'EOF'
Usage: scripts/desktop-release.sh [options]

Platform selection (default: --all):
  --all                    Build macOS (arm64 + x64), Windows (x64), and Linux (x64).
  --mac, --mac-only        Build macOS only.
  --win, --win-only        Build Windows only.
  --linux, --linux-only    Build Linux only.
  --mac-arch <arch>        macOS arch: arm64 | x64 | all (default: all).
  --linux-bundles <list>   Comma-separated Linux Tauri bundles
                           (default: deb,rpm,appimage on native Linux; deb,rpm via Docker).

Signing & notarization (macOS):
  --unsigned               Allow unsigned macOS build (development only).
  --notarize               Require Apple notarization credentials and fail if missing.
                           (Without --notarize, script auto-notarizes if credentials are set.)

Output, Docker & cleanup:
  --out-dir <path>         Output directory (default: <repo>/release-artifacts).
  --docker-context <name>  Docker context to use for Linux amd64 builder container.
  --keep-cache             Skip automatic post-build cleanup.
  --deep-clean             Run scripts/desktop-clean.sh --deep after packaging.
  --clean-only             Only run cleanup and exit.
  -h, --help               Show this help message.

Environment variables (see apps/desktop/CODESIGNING.md and apps/desktop/.env.example):
  APPLE_SIGNING_IDENTITY   Optional explicit cert name/SHA-1 (otherwise auto-discovered from keychain).
  APPLE_CERTIFICATE        Optional Base64 .p12 for CI (also accepts MAC_CSC_LINK / CSC_LINK).
  APPLE_CERTIFICATE_PASSWORD  Password for .p12 (also accepts MAC_CSC_KEY_PASSWORD / CSC_KEY_PASSWORD).
  APPLE_NOTARY_PROFILE     Keychain profile for notarytool (recommended).
  APPLE_API_KEY / APPLE_API_ISSUER / APPLE_API_KEY_PATH
  APPLE_ID / APPLE_APP_SPECIFIC_PASSWORD (or APPLE_PASSWORD) / APPLE_TEAM_ID
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --all)
      BUILD_MAC=true; BUILD_WIN=true; BUILD_LINUX=true; PLATFORM_EXPLICIT=true
      shift
      ;;
    --mac|--mac-only)
      BUILD_MAC=true; PLATFORM_EXPLICIT=true
      shift
      ;;
    --win|--win-only)
      BUILD_WIN=true; PLATFORM_EXPLICIT=true
      shift
      ;;
    --linux|--linux-only)
      BUILD_LINUX=true; PLATFORM_EXPLICIT=true
      shift
      ;;
    --mac-arch)
      [[ $# -ge 2 ]] || { echo "[release] ERROR: --mac-arch requires a value" >&2; exit 1; }
      MAC_ARCH="$2"
      shift 2
      ;;
    --mac-arch=*)
      MAC_ARCH="${1#--mac-arch=}"
      shift
      ;;
    --linux-bundles)
      [[ $# -ge 2 ]] || { echo "[release] ERROR: --linux-bundles requires a value" >&2; exit 1; }
      LINUX_BUNDLES="$2"
      shift 2
      ;;
    --linux-bundles=*)
      LINUX_BUNDLES="${1#--linux-bundles=}"
      shift
      ;;
    --out-dir)
      [[ $# -ge 2 ]] || { echo "[release] ERROR: --out-dir requires a value" >&2; exit 1; }
      OUT_DIR="$2"
      shift 2
      ;;
    --out-dir=*)
      OUT_DIR="${1#--out-dir=}"
      shift
      ;;
    --docker-context)
      [[ $# -ge 2 ]] || { echo "[release] ERROR: --docker-context requires a value" >&2; exit 1; }
      DOCKER_CONTEXT_OVERRIDE="$2"
      shift 2
      ;;
    --docker-context=*)
      DOCKER_CONTEXT_OVERRIDE="${1#--docker-context=}"
      shift
      ;;
    --unsigned)
      ALLOW_UNSIGNED=true
      shift
      ;;
    --notarize)
      REQUIRE_NOTARIZE=true
      shift
      ;;
    --keep-cache)
      KEEP_CACHE=true
      shift
      ;;
    --deep-clean)
      DEEP_CLEAN=true
      shift
      ;;
    --clean-only)
      CLEAN_ONLY=true
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "[release] ERROR: Unknown option: $1" >&2
      usage
      exit 1
      ;;
  esac
done

if [[ "$CLEAN_ONLY" == true ]]; then
  if [[ "$DEEP_CLEAN" == true ]]; then
    exec bash "$SCRIPT_DIR/desktop-clean.sh" --deep
  fi
  exec bash "$SCRIPT_DIR/desktop-clean.sh"
fi

if [[ "$PLATFORM_EXPLICIT" == false ]]; then
  BUILD_MAC=true
  BUILD_WIN=true
  BUILD_LINUX=true
fi

case "$MAC_ARCH" in
  arm64|x64|all) ;;
  *)
    echo "[release] ERROR: Invalid --mac-arch '$MAC_ARCH' (expected arm64, x64, or all)" >&2
    exit 1
    ;;
esac

if [[ "${CSC_IDENTITY_AUTO_DISCOVERY:-true}" == "false" ]]; then
  ALLOW_UNSIGNED=true
fi

# Auto-load local apps/desktop/.env if present (without overriding existing shell env vars)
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

# Auto-load Tauri updater Ed25519 signing key if available (for createUpdaterArtifacts)
if [[ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ]]; then
  if [[ -z "${TAURI_SIGNING_PRIVATE_KEY_PATH:-}" && -f "$HOME/.tauri/mateone.key" ]]; then
    export TAURI_SIGNING_PRIVATE_KEY_PATH="$HOME/.tauri/mateone.key"
  fi
  if [[ -n "${TAURI_SIGNING_PRIVATE_KEY_PATH:-}" && -f "${TAURI_SIGNING_PRIVATE_KEY_PATH}" ]]; then
    export TAURI_SIGNING_PRIVATE_KEY="$(cat "${TAURI_SIGNING_PRIVATE_KEY_PATH}")"
  fi
fi
if [[ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" && -z "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD+x}" ]]; then
  export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""
fi

# Make OUT_DIR absolute
mkdir -p "$OUT_DIR"
OUT_DIR="$(cd "$OUT_DIR" && pwd)"

HOST_OS="$(uname -s)"
HOST_ARCH="$(uname -m)"

if [[ -z "$LINUX_BUNDLES" ]]; then
  if [[ "$HOST_OS" == "Linux" ]]; then
    LINUX_BUNDLES="deb,rpm,appimage"
  else
    LINUX_BUNDLES="deb,rpm"
  fi
fi

has_notarize_creds() {
  if [[ -n "${APPLE_NOTARY_PROFILE:-}" ]]; then
    return 0
  fi
  if [[ -n "${APPLE_API_KEY:-}" && -n "${APPLE_API_ISSUER:-}" && -n "${APPLE_API_KEY_PATH:-}" ]]; then
    return 0
  fi
  local pass="${APPLE_PASSWORD:-${APPLE_APP_SPECIFIC_PASSWORD:-}}"
  if [[ -n "${APPLE_ID:-}" && -n "$pass" ]]; then
    return 0
  fi
  return 1
}

read_json_version() {
  node -e "const fs=require('fs'); console.log(JSON.parse(fs.readFileSync(process.argv[1],'utf8')).version);" "$1"
}

read_toml_version() {
  python3 - "$1" <<'PY'
import re, sys
text = open(sys.argv[1], encoding="utf-8").read()
m = re.search(r'^version\s*=\s*"([^"]+)"', text, re.M)
if not m:
    raise SystemExit(f"version not found in {sys.argv[1]}")
print(m.group(1))
PY
}

select_amd64_docker_context() {
  if [[ -n "$DOCKER_CONTEXT_OVERRIDE" ]]; then
    echo "$DOCKER_CONTEXT_OVERRIDE"
    return 0
  fi
  local ctx platforms
  for ctx in desktop-linux default "$(docker context show 2>/dev/null || true)"; do
    [[ -z "$ctx" ]] && continue
    if ! docker --context "$ctx" info >/dev/null 2>&1; then
      continue
    fi
    platforms="$(docker --context "$ctx" buildx ls 2>/dev/null | awk -v c="$ctx" '$1 ~ ("^" c "\\*?$") {found=1; next} found && /running/ {print; exit}' || true)"
    if [[ "$platforms" == *"linux/amd64"* ]]; then
      echo "$ctx"
      return 0
    fi
    # Fallback check: run a quick inspect on buildx default node
    if docker --context "$ctx" buildx inspect 2>/dev/null | grep -q "linux/amd64"; then
      echo "$ctx"
      return 0
    fi
  done
  return 1
}

detach_mateone_volumes() {
  if [[ "$HOST_OS" != "Darwin" || ! -d /Volumes ]]; then
    return 0
  fi
  shopt -s nullglob
  local vol
  for vol in /Volumes/MateOne*; do
    hdiutil detach -force "$vol" >/dev/null 2>&1 || true
  done
  shopt -u nullglob
}

# =============================================================================
# Stage 0: Preflight & Version Lock
# =============================================================================
echo "╔══════════════════════════════════════════════════════════════╗"
echo "║          MateOne Desktop — Fixed Release Pipeline           ║"
echo "╚══════════════════════════════════════════════════════════════╝"

for tool in node npm rustc cargo python3; do
  command -v "$tool" >/dev/null 2>&1 || { echo "[release] ERROR: Missing required tool: $tool" >&2; exit 1; }
done

VERSION="$(read_json_version "$TAURI_DIR/tauri.conf.json")"
V_DESKTOP_PKG="$(read_json_version "$DESKTOP_DIR/package.json")"
V_WEB_PKG="$(read_json_version "$WEB_DIR/package.json")"
V_DESKTOP_CARGO="$(read_toml_version "$TAURI_DIR/Cargo.toml")"
V_RUST_CARGO="$(read_toml_version "$RUST_DIR/Cargo.toml")"

echo "[stage 0] Version lock check: target=$VERSION"
if [[ "$VERSION" != "$V_DESKTOP_PKG" || "$VERSION" != "$V_WEB_PKG" || "$VERSION" != "$V_DESKTOP_CARGO" || "$VERSION" != "$V_RUST_CARGO" ]]; then
  echo "[release] ERROR: Version mismatch across manifests!" >&2
  echo "  tauri.conf.json:          $VERSION" >&2
  echo "  apps/desktop/package.json:$V_DESKTOP_PKG" >&2
  echo "  apps/web/package.json:    $V_WEB_PKG" >&2
  echo "  src-tauri/Cargo.toml:     $V_DESKTOP_CARGO" >&2
  echo "  rust/Cargo.toml:          $V_RUST_CARGO" >&2
  exit 1
fi

echo "[stage 0] Host: $HOST_OS/$HOST_ARCH | Free disk: $(df -h "$ROOT_DIR" | awk 'NR==2 {print $4}')"
echo "[stage 0] Targets: mac=$BUILD_MAC (arch=$MAC_ARCH) | win=$BUILD_WIN | linux=$BUILD_LINUX (bundles=$LINUX_BUNDLES)"
echo "[stage 0] Output dir: $OUT_DIR"

# Verify platform-specific prerequisites up front
MAC_TARGETS=()
if [[ "$BUILD_MAC" == true ]]; then
  if [[ "$HOST_OS" != "Darwin" ]]; then
    echo "[release] ERROR: macOS packaging requires a macOS host." >&2
    exit 1
  fi
  for tool in codesign hdiutil security xcrun file; do
    command -v "$tool" >/dev/null 2>&1 || { echo "[release] ERROR: Missing macOS tool: $tool" >&2; exit 1; }
  done
  case "$MAC_ARCH" in
    arm64) MAC_TARGETS=("aarch64-apple-darwin") ;;
    x64)   MAC_TARGETS=("x86_64-apple-darwin") ;;
    all)   MAC_TARGETS=("aarch64-apple-darwin" "x86_64-apple-darwin") ;;
  esac

  # Map MateClaw-style CI cert variables to Tauri variables if provided
  if [[ -z "${APPLE_CERTIFICATE:-}" ]]; then
    if [[ -n "${MAC_CSC_LINK:-}" ]]; then
      export APPLE_CERTIFICATE="$MAC_CSC_LINK"
    elif [[ -n "${CSC_LINK:-}" ]]; then
      export APPLE_CERTIFICATE="$CSC_LINK"
    fi
  fi
  if [[ -z "${APPLE_CERTIFICATE_PASSWORD:-}" ]]; then
    if [[ -n "${MAC_CSC_KEY_PASSWORD:-}" ]]; then
      export APPLE_CERTIFICATE_PASSWORD="$MAC_CSC_KEY_PASSWORD"
    elif [[ -n "${CSC_KEY_PASSWORD:-}" ]]; then
      export APPLE_CERTIFICATE_PASSWORD="$CSC_KEY_PASSWORD"
    fi
  fi

  MAC_SIGN_STATUS="unsigned"
  if [[ "$ALLOW_UNSIGNED" == false ]]; then
    if [[ -z "${APPLE_SIGNING_IDENTITY:-}" ]]; then
      APPLE_SIGNING_IDENTITY="$(security find-identity -v -p codesigning 2>/dev/null | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -n 1 || true)"
    fi
    if [[ -n "${APPLE_SIGNING_IDENTITY:-}" ]]; then
      export APPLE_SIGNING_IDENTITY
      MAC_SIGN_STATUS="signed ($APPLE_SIGNING_IDENTITY)"
      echo "[stage 0] macOS signing Mode A (local keychain): $APPLE_SIGNING_IDENTITY"
    elif [[ -n "${APPLE_CERTIFICATE:-}" ]]; then
      MAC_SIGN_STATUS="signed (CI certificate)"
      echo "[stage 0] macOS signing Mode B (CI .p12 via APPLE_CERTIFICATE)."
      echo "[stage 0] Tip: On local macOS, prefer installing the cert in login keychain to avoid temporary keychain hangs."
    else
      echo "[release] ERROR: No Developer ID Application certificate found in local keychain and no APPLE_CERTIFICATE set." >&2
      echo "  Install your certificate (see apps/desktop/CODESIGNING.md) or pass --unsigned for dev builds." >&2
      exit 1
    fi
    if [[ "$REQUIRE_NOTARIZE" == true ]] && ! has_notarize_creds; then
      echo "[release] ERROR: --notarize specified but no Apple notarization credentials found." >&2
      echo "  See apps/desktop/CODESIGNING.md for setup." >&2
      exit 1
    fi
  else
    echo "[stage 0] WARNING: --unsigned enabled; macOS artifacts will NOT be formally signed."
  fi
fi

if [[ "$BUILD_WIN" == true ]]; then
  if [[ "$HOST_OS" == "Darwin" || "$HOST_OS" == "Linux" ]]; then
    export PATH="/opt/homebrew/opt/llvm/bin:/opt/homebrew/bin:$PATH"
    for tool in cargo-xwin clang-cl lld-link llvm-rc makensis file; do
      command -v "$tool" >/dev/null 2>&1 || { echo "[release] ERROR: Missing Windows cross-build tool: $tool" >&2; exit 1; }
    done
  fi
fi

DOCKER_CTX=""
if [[ "$BUILD_LINUX" == true && "$HOST_OS" != "Linux" ]]; then
  command -v docker >/dev/null 2>&1 || { echo "[release] ERROR: Docker is required to build Linux x64 packages on $HOST_OS." >&2; exit 1; }
  DOCKER_CTX="$(select_amd64_docker_context || true)"
  if [[ -z "$DOCKER_CTX" ]]; then
    echo "[release] ERROR: No running Docker context with linux/amd64 support found." >&2
    echo "  Try: docker context ls  or pass --docker-context desktop-linux" >&2
    exit 1
  fi
  echo "[stage 0] Selected Docker context for Linux amd64: $DOCKER_CTX"
fi

# Remove stale artifacts for platforms being rebuilt so SHA256SUMS.txt stays clean
if [[ "$BUILD_MAC" == true ]]; then
  for t in "${MAC_TARGETS[@]}"; do
    lbl="aarch64"; [[ "$t" == "x86_64-apple-darwin" ]] && lbl="x64"
    rm -f "$OUT_DIR/MateOne_${VERSION}_${lbl}.dmg"
  done
fi
if [[ "$BUILD_WIN" == true ]]; then
  rm -f "$OUT_DIR/MateOne_${VERSION}_x64-setup.exe"
fi
if [[ "$BUILD_LINUX" == true ]]; then
  rm -f "$OUT_DIR/MateOne_${VERSION}"_*.deb "$OUT_DIR/MateOne-${VERSION}"-*.rpm "$OUT_DIR/MateOne_${VERSION}"_*.AppImage
fi

# =============================================================================
# Stage 1: Web & Desktop JS dependencies
# =============================================================================
echo ""
echo "[stage 1] Ensuring Web & Desktop JS dependencies..."
if [[ ! -d "$WEB_DIR/node_modules" ]]; then
  npm --prefix "$WEB_DIR" ci
fi
if [[ ! -d "$DESKTOP_DIR/node_modules" ]]; then
  npm --prefix "$DESKTOP_DIR" ci
fi

# Track macOS notarization summary
MAC_NOTARY_SUMMARY="skipped"

# =============================================================================
# Stage 2: macOS Formal Signed Build
# =============================================================================
build_macos_target() {
  local target="$1"
  local arch_label="$2"
  local expected_file_arch="$3"

  echo ""
  echo "── [stage 2] macOS build: $target ($arch_label) ──"
  export MACOSX_DEPLOYMENT_TARGET=10.15

  echo "  → Building Rust sidecar (mateone-cli)..."
  cargo build --release --manifest-path "$RUST_DIR/Cargo.toml" -p mateone-cli --target "$target"

  mkdir -p "$TAURI_DIR/binaries"
  local sidecar_src="$RUST_DIR/target/$target/release/mateone"
  local sidecar_dst="$TAURI_DIR/binaries/mateone-$target"
  cp "$sidecar_src" "$sidecar_dst"
  chmod +x "$sidecar_dst"

  local sidecar_info
  sidecar_info="$(file "$sidecar_dst")"
  echo "  → Sidecar arch: $sidecar_info"
  if [[ "$sidecar_info" != *"$expected_file_arch"* ]]; then
    echo "[release] ERROR: Unexpected sidecar architecture for $target: $sidecar_info" >&2
    exit 1
  fi

  # Verify native arch sidecar runs cleanly before signing
  if [[ ( "$HOST_ARCH" == "arm64" && "$target" == "aarch64-apple-darwin" ) || ( "$HOST_ARCH" == "x86_64" && "$target" == "x86_64-apple-darwin" ) ]]; then
    "$sidecar_dst" version
  fi

  # Pre-sign sidecar with Hardened Runtime + Entitlements (when signing enabled)
  if [[ "$ALLOW_UNSIGNED" == false && -n "${APPLE_SIGNING_IDENTITY:-}" ]]; then
    echo "  → Pre-signing sidecar with Developer ID + Hardened Runtime..."
    codesign --force --options runtime --timestamp \
      --entitlements "$TAURI_DIR/Entitlements.plist" \
      --sign "$APPLE_SIGNING_IDENTITY" \
      "$sidecar_dst"
    codesign --verify --strict --verbose=2 "$sidecar_dst"
  fi

  detach_mateone_volumes

  local bundle_dir="$TAURI_DIR/target/$target/release/bundle"
  rm -rf "$bundle_dir/macos" "$bundle_dir/dmg"

  echo "  → Building Tauri app & DMG bundle..."
  # Unset notarization env vars inside tauri build so we do a single deterministic
  # DMG sign + notarize + staple pass right after bundling.
  set +e
  (
    unset APPLE_ID APPLE_PASSWORD APPLE_APP_SPECIFIC_PASSWORD APPLE_TEAM_ID
    unset APPLE_API_KEY APPLE_API_ISSUER APPLE_API_KEY_PATH
    if [[ "$ALLOW_UNSIGNED" == true ]]; then
      unset APPLE_SIGNING_IDENTITY APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD
    fi
    npm --prefix "$DESKTOP_DIR" run build -- --target "$target" --bundles app,dmg
  )
  local tauri_rc=$?
  set -e

  local app_path="$bundle_dir/macos/MateOne.app"
  if [[ "$tauri_rc" -ne 0 && ! -d "$app_path" ]]; then
    echo "[release] ERROR: Tauri build failed before creating $app_path (exit=$tauri_rc)." >&2
    exit "$tauri_rc"
  fi

  # Fallback if headless bundle_dmg.sh failed after producing MateOne.app
  shopt -s nullglob
  local dmg_candidates=("$bundle_dir"/dmg/*.dmg)
  shopt -u nullglob
  local dmg_path=""
  if [[ "${#dmg_candidates[@]}" -eq 0 ]]; then
    echo "  → DMG not produced by bundle_dmg.sh; creating deterministically with hdiutil..."
    detach_mateone_volumes
    local stage_dir
    stage_dir="$(mktemp -d /tmp/mateone-desktop-dmg-XXXXXX)"
    cp -R "$app_path" "$stage_dir/"
    ln -s /Applications "$stage_dir/Applications"
    mkdir -p "$bundle_dir/dmg"
    dmg_path="$bundle_dir/dmg/MateOne_${VERSION}_${arch_label}.dmg"
    hdiutil create -volname "MateOne" -srcfolder "$stage_dir" -ov -format UDZO "$dmg_path"
    rm -rf "$stage_dir"
  else
    dmg_path="${dmg_candidates[0]}"
  fi

  # Verify .app and embedded executables
  echo "  → Verifying .app contents & architecture..."
  file "$app_path/Contents/MacOS/"*
  if [[ "$ALLOW_UNSIGNED" == false ]]; then
    codesign --verify --deep --strict --verbose=2 "$app_path"
    local app_sig_info bin_sig_info
    app_sig_info="$(codesign -dvv "$app_path" 2>&1)"
    echo "$app_sig_info" | grep -E '^(Authority=|Timestamp=|Runtime Version=|CodeDirectory.*flags=|TeamIdentifier=|Identifier=)' || true
    if [[ "$app_sig_info" != *"Authority=Developer ID Application"* ]]; then
      echo "[release] ERROR: $app_path is NOT signed with Developer ID Application!" >&2
      exit 1
    fi
    if [[ "$app_sig_info" != *"runtime"* ]]; then
      echo "[release] ERROR: $app_path is missing Hardened Runtime flag!" >&2
      exit 1
    fi
    if [[ "$app_sig_info" != *"Timestamp="* ]]; then
      echo "[release] ERROR: $app_path is missing secure timestamp!" >&2
      exit 1
    fi
    bin_sig_info="$(codesign -dvv "$app_path/Contents/MacOS/mateone" 2>&1)"
    if [[ "$bin_sig_info" != *"Authority=Developer ID Application"* || "$bin_sig_info" != *"runtime"* ]]; then
      echo "[release] ERROR: Embedded sidecar Contents/MacOS/mateone failed formal signature check!" >&2
      exit 1
    fi

    # Sign the DMG container itself
    if [[ -n "${APPLE_SIGNING_IDENTITY:-}" ]]; then
      echo "  → Signing DMG with Developer ID + timestamp..."
      codesign --force --sign "$APPLE_SIGNING_IDENTITY" --timestamp "$dmg_path"
    fi
    codesign --verify --strict --verbose=2 "$dmg_path"
    local dmg_sig_info
    dmg_sig_info="$(codesign -dvv "$dmg_path" 2>&1)"
    echo "$dmg_sig_info" | grep -E '^(Authority=|Timestamp=|TeamIdentifier=)' || true
  fi

  echo "  → Verifying DMG image integrity..."
  hdiutil verify "$dmg_path"

  local final_dmg="$OUT_DIR/MateOne_${VERSION}_${arch_label}.dmg"
  cp -f "$dmg_path" "$final_dmg"

  if [[ "$ALLOW_UNSIGNED" == false ]]; then
    if has_notarize_creds; then
      echo "  → Submitting $final_dmg for Apple notarization..."
      bash "$SCRIPT_DIR/desktop-notarize-macos.sh" "$final_dmg"
      MAC_NOTARY_SUMMARY="notarized + stapled"
    else
      MAC_NOTARY_SUMMARY="pending (no credentials in env)"
      echo "  [WARN] Signed with Developer ID, notarization skipped (no credentials in env)."
      echo "         Run later: bash scripts/desktop-notarize-macos.sh \"$final_dmg\""
    fi
  else
    MAC_NOTARY_SUMMARY="unsigned build"
  fi

  # Package & Ed25519-sign macOS updater bundle (.app.tar.gz + .sig)
  if [[ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]]; then
    local updater_tar="$OUT_DIR/MateOne_${VERSION}_${arch_label}.app.tar.gz"
    local updater_sig="${updater_tar}.sig"
    if [[ "$ALLOW_UNSIGNED" == false && "$MAC_NOTARY_SUMMARY" == "notarized + stapled" ]]; then
      echo "  → Stapling $app_path and building signed updater archive..."
      xcrun stapler staple "$app_path" >/dev/null 2>&1 || true
      rm -f "$updater_tar" "$updater_sig"
      COPYFILE_DISABLE=1 tar -czf "$updater_tar" -C "$(dirname "$app_path")" "$(basename "$app_path")"
      env -u TAURI_SIGNING_PRIVATE_KEY_PATH "$DESKTOP_DIR/node_modules/.bin/tauri" signer sign --app-version "$VERSION" "$updater_tar" >/dev/null
    else
      shopt -s nullglob
      local emitted_tars=("$bundle_dir/macos/"*.app.tar.gz)
      shopt -u nullglob
      if [[ "${#emitted_tars[@]}" -gt 0 && -f "${emitted_tars[0]}.sig" ]]; then
        cp -f "${emitted_tars[0]}" "$updater_tar"
        cp -f "${emitted_tars[0]}.sig" "$updater_sig"
      else
        rm -f "$updater_tar" "$updater_sig"
        COPYFILE_DISABLE=1 tar -czf "$updater_tar" -C "$(dirname "$app_path")" "$(basename "$app_path")"
        env -u TAURI_SIGNING_PRIVATE_KEY_PATH "$DESKTOP_DIR/node_modules/.bin/tauri" signer sign --app-version "$VERSION" "$updater_tar" >/dev/null
      fi
    fi
    echo "  ✓ Updater archive: $(basename "$updater_tar") + .sig"
  fi

  echo "  ✓ Ready: $final_dmg ($(ls -lh "$final_dmg" | awk '{print $5}'))"
}

if [[ "$BUILD_MAC" == true ]]; then
  for t in "${MAC_TARGETS[@]}"; do
    if [[ "$t" == "aarch64-apple-darwin" ]]; then
      build_macos_target "$t" "aarch64" "arm64"
    else
      build_macos_target "$t" "x64" "x86_64"
    fi
  done
fi

# =============================================================================
# Stage 3: Windows x64 NSIS Build
# =============================================================================
if [[ "$BUILD_WIN" == true ]]; then
  echo ""
  echo "── [stage 3] Windows x64 build (x86_64-pc-windows-msvc / NSIS) ──"
  WIN_TARGET="x86_64-pc-windows-msvc"
  mkdir -p "$TAURI_DIR/binaries"

  if [[ "$HOST_OS" == "Darwin" || "$HOST_OS" == "Linux" ]]; then
    echo "  → Building Windows sidecar with cargo-xwin..."
    cargo xwin build --release --manifest-path "$RUST_DIR/Cargo.toml" -p mateone-cli --target "$WIN_TARGET"
    cp "$RUST_DIR/target/$WIN_TARGET/release/mateone.exe" "$TAURI_DIR/binaries/mateone-$WIN_TARGET.exe"
    echo "  → Building NSIS installer with Tauri + cargo-xwin..."
    npm --prefix "$DESKTOP_DIR" run build -- --runner cargo-xwin --target "$WIN_TARGET" --bundles nsis
  else
    echo "  → Building Windows sidecar with cargo..."
    cargo build --release --manifest-path "$RUST_DIR/Cargo.toml" -p mateone-cli --target "$WIN_TARGET"
    cp "$RUST_DIR/target/$WIN_TARGET/release/mateone.exe" "$TAURI_DIR/binaries/mateone-$WIN_TARGET.exe"
    echo "  → Building NSIS installer with Tauri..."
    npm --prefix "$DESKTOP_DIR" run build -- --target "$WIN_TARGET" --bundles nsis
  fi

  shopt -s nullglob
  win_exes=("$TAURI_DIR/target/$WIN_TARGET/release/bundle/nsis/"*.exe)
  shopt -u nullglob
  if [[ "${#win_exes[@]}" -eq 0 ]]; then
    echo "[release] ERROR: No Windows NSIS installer generated under bundle/nsis/." >&2
    exit 1
  fi
  final_exe="$OUT_DIR/MateOne_${VERSION}_x64-setup.exe"
  cp -f "${win_exes[0]}" "$final_exe"
  if [[ -f "${win_exes[0]}.sig" ]]; then
    cp -f "${win_exes[0]}.sig" "${final_exe}.sig"
    echo "  ✓ Updater sig: $(basename "${final_exe}.sig")"
  elif [[ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]]; then
    rm -f "${final_exe}.sig"
      env -u TAURI_SIGNING_PRIVATE_KEY_PATH "$DESKTOP_DIR/node_modules/.bin/tauri" signer sign --app-version "$VERSION" "$final_exe" >/dev/null
    echo "  ✓ Updater sig: $(basename "${final_exe}.sig")"
  fi
  if command -v file >/dev/null 2>&1; then
    echo "  → Output file type: $(file "$final_exe")"
  fi
  echo "  ✓ Ready: $final_exe ($(ls -lh "$final_exe" | awk '{print $5}'))"
fi

# =============================================================================
# Stage 4: Linux x64 Build
# =============================================================================
if [[ "$BUILD_LINUX" == true ]]; then
  echo ""
  echo "── [stage 4] Linux x64 build (x86_64-unknown-linux-gnu / bundles: $LINUX_BUNDLES) ──"
  LINUX_TARGET="x86_64-unknown-linux-gnu"

  if [[ "$HOST_OS" == "Linux" ]]; then
    echo "  → Building Linux sidecar natively..."
    cargo build --release --manifest-path "$RUST_DIR/Cargo.toml" -p mateone-cli --target "$LINUX_TARGET"
    mkdir -p "$TAURI_DIR/binaries"
    cp "$RUST_DIR/target/$LINUX_TARGET/release/mateone" "$TAURI_DIR/binaries/mateone-$LINUX_TARGET"
    chmod +x "$TAURI_DIR/binaries/mateone-$LINUX_TARGET"
    "$TAURI_DIR/binaries/mateone-$LINUX_TARGET" version
    echo "  → Building Tauri Linux bundles..."
    APPIMAGE_EXTRACT_AND_RUN=1 NO_STRIP=true \
      npm --prefix "$DESKTOP_DIR" run build -- --target "$LINUX_TARGET" --bundles "$LINUX_BUNDLES"
    shopt -s nullglob
    for f in "$TAURI_DIR/target/$LINUX_TARGET/release/bundle/deb/"*.deb \
             "$TAURI_DIR/target/$LINUX_TARGET/release/bundle/rpm/"*.rpm \
             "$TAURI_DIR/target/$LINUX_TARGET/release/bundle/appimage/"*.AppImage \
             "$TAURI_DIR/target/$LINUX_TARGET/release/bundle/appimage/"*.AppImage.sig; do
      [[ -f "$f" ]] && cp -f "$f" "$OUT_DIR/$(basename "$f")"
    done
    shopt -u nullglob
  else
    BUILDER_IMAGE="mateone-linux-desktop-builder:latest"
    if docker --context "$DOCKER_CTX" image inspect "$BUILDER_IMAGE" >/dev/null 2>&1; then
      echo "  → Reusing cached Docker image $BUILDER_IMAGE (context=$DOCKER_CTX)..."
    else
      echo "  → Building Docker image $BUILDER_IMAGE (context=$DOCKER_CTX, platform=linux/amd64)..."
      docker --context "$DOCKER_CTX" build \
        --platform linux/amd64 \
        --build-arg DEBIAN_MIRROR="${DEBIAN_MIRROR:-https://deb.debian.org}" \
        -f "$DESKTOP_DIR/docker/Dockerfile.linux-builder" \
        -t "$BUILDER_IMAGE" \
        "$DESKTOP_DIR/docker"
    fi

    echo "  → Running isolated Linux x64 build container (auto-removed on exit)..."
    docker --context "$DOCKER_CTX" run --rm \
      --platform linux/amd64 \
      --name "mateone-desktop-linux-build-$$" \
      -v "$ROOT_DIR:/src:ro" \
      -v "$OUT_DIR:/out" \
      -e LINUX_BUNDLES="$LINUX_BUNDLES" \
      -e VERSION="$VERSION" \
      -e TAURI_SIGNING_PRIVATE_KEY="${TAURI_SIGNING_PRIVATE_KEY:-}" \
      -e TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}" \
      "$BUILDER_IMAGE" \
      bash -euo pipefail -c '
        mkdir -p /work
        tar -C /src \
          --exclude=node_modules \
          --exclude=target \
          --exclude=dist \
          --exclude=binaries \
          --exclude=gen \
          --exclude=.DS_Store \
          -cf - rust apps/web apps/desktop | tar -C /work -xf -

        echo "  [linux] Installing npm dependencies..."
        npm --prefix /work/apps/web ci
        npm --prefix /work/apps/desktop ci

        echo "  [linux] Building mateone-cli sidecar..."
        cargo build --release --manifest-path /work/rust/Cargo.toml -p mateone-cli --target x86_64-unknown-linux-gnu
        mkdir -p /work/apps/desktop/src-tauri/binaries
        cp /work/rust/target/x86_64-unknown-linux-gnu/release/mateone \
           /work/apps/desktop/src-tauri/binaries/mateone-x86_64-unknown-linux-gnu
        chmod +x /work/apps/desktop/src-tauri/binaries/mateone-x86_64-unknown-linux-gnu
        /work/apps/desktop/src-tauri/binaries/mateone-x86_64-unknown-linux-gnu version

        echo "  [linux] Building Tauri bundles: $LINUX_BUNDLES"
        APPIMAGE_EXTRACT_AND_RUN=1 NO_STRIP=true \
          npm --prefix /work/apps/desktop run build -- --target x86_64-unknown-linux-gnu --bundles "$LINUX_BUNDLES"

        shopt -s nullglob
        copied=0
        for f in /work/apps/desktop/src-tauri/target/x86_64-unknown-linux-gnu/release/bundle/deb/*.deb \
                 /work/apps/desktop/src-tauri/target/x86_64-unknown-linux-gnu/release/bundle/rpm/*.rpm \
                 /work/apps/desktop/src-tauri/target/x86_64-unknown-linux-gnu/release/bundle/appimage/*.AppImage \
                 /work/apps/desktop/src-tauri/target/x86_64-unknown-linux-gnu/release/bundle/appimage/*.AppImage.sig; do
          [[ -f "$f" ]] || continue
          cp -f "$f" "/out/$(basename "$f")"
          echo "  [linux] Exported: $(basename "$f")"
          copied=$((copied + 1))
        done
        shopt -u nullglob
        if [[ "$copied" -eq 0 ]]; then
          echo "  [linux] ERROR: No Linux installer bundles produced!" >&2
          exit 1
        fi
      '
  fi
fi

# =============================================================================
# Stage 5: Generate updater manifests (latest.json / latest-gitee.json), SHA256SUMS.txt & Summary
# =============================================================================
echo ""
echo "── [stage 5] Generating updater manifests & SHA256SUMS.txt ──"
python3 - "$OUT_DIR" "$VERSION" <<'PY'
import datetime, json, pathlib, sys

out_dir = pathlib.Path(sys.argv[1])
version = sys.argv[2]
tag = f"v{version}"
pub_date = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

candidates = [
    ("darwin-aarch64", f"MateOne_{version}_aarch64.app.tar.gz"),
    ("darwin-x86_64", f"MateOne_{version}_x64.app.tar.gz"),
    ("windows-x86_64", f"MateOne_{version}_x64-setup.exe"),
    ("linux-x86_64", f"MateOne_{version}_amd64.AppImage"),
]

gh_platforms = {}
gitee_platforms = {}
for plat, fname in candidates:
    art = out_dir / fname
    sig = out_dir / f"{fname}.sig"
    if art.is_file() and sig.is_file():
        sig_text = sig.read_text(encoding="utf-8").strip()
        gh_platforms[plat] = {
            "signature": sig_text,
            "url": f"https://github.com/mateaix/mateone/releases/download/{tag}/{fname}",
        }
        gitee_platforms[plat] = {
            "signature": sig_text,
            "url": f"https://gitee.com/mateos/mateone/releases/download/{tag}/{fname}",
        }

if gh_platforms:
    notes = f"MateOne {tag} release. See https://github.com/mateaix/mateone/releases/tag/{tag}"
    (out_dir / "latest.json").write_text(
        json.dumps({"version": version, "notes": notes, "pub_date": pub_date, "platforms": gh_platforms}, indent=2) + "\n",
        encoding="utf-8",
    )
    gitee_notes = f"MateOne {tag} 正式版。详见 https://gitee.com/mateos/mateone/releases/tag/{tag}"
    (out_dir / "latest-gitee.json").write_text(
        json.dumps({"version": version, "notes": gitee_notes, "pub_date": pub_date, "platforms": gitee_platforms}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"  ✓ Generated latest.json & latest-gitee.json for platforms: {', '.join(gh_platforms.keys())}")
else:
    print("  [WARN] No signed updater artifacts found; skipping latest.json generation.")
PY

(
  cd "$OUT_DIR"
  shopt -s nullglob
  files=(
    MateOne_${VERSION}_*.dmg
    MateOne_${VERSION}_*.exe
    MateOne_${VERSION}_*.deb
    MateOne-${VERSION}-*.rpm
    MateOne_${VERSION}_*.AppImage
    MateOne_${VERSION}_*.app.tar.gz
    MateOne_${VERSION}_*.sig
    latest.json
  )
  shopt -u nullglob
  if [[ "${#files[@]}" -eq 0 ]]; then
    echo "[release] ERROR: No release installers found in $OUT_DIR!" >&2
    exit 1
  fi
  LC_ALL=C printf '%s\n' "${files[@]}" | sort -u | while IFS= read -r fname; do
    [[ -f "$fname" ]] || continue
    if command -v shasum >/dev/null 2>&1; then
      shasum -a 256 "$fname"
    else
      sha256sum "$fname"
    fi
  done > SHA256SUMS.txt
)

echo ""
echo "╔══════════════════════════════════════════════════════════════╗"
echo "║                 Release Artifacts Summary                    ║"
echo "╚══════════════════════════════════════════════════════════════╝"
echo "  Version:       $VERSION"
echo "  Output dir:    $OUT_DIR"
if [[ "$BUILD_MAC" == true ]]; then
  echo "  macOS signing: $MAC_SIGN_STATUS"
  echo "  macOS notary:  $MAC_NOTARY_SUMMARY"
fi
echo ""
ls -lh "$OUT_DIR"
echo ""
echo "SHA256SUMS.txt:"
cat "$OUT_DIR/SHA256SUMS.txt"

# =============================================================================
# Stage 6: Post-Build Cleanup
# =============================================================================
if [[ "$KEEP_CACHE" == false ]]; then
  echo ""
  echo "── [stage 6] Running post-build cleanup ──"
  if [[ "$DEEP_CLEAN" == true ]]; then
    bash "$SCRIPT_DIR/desktop-clean.sh" --deep
  else
    bash "$SCRIPT_DIR/desktop-clean.sh"
  fi
else
  echo ""
  echo "[stage 6] Skipped cleanup (--keep-cache specified)."
fi

echo ""
echo "[release] Done."
