#!/usr/bin/env bash
set -euo pipefail

# One-line installer for MateOne Personal Mode (zero JDK / zero Node required).
# Downloads the prebuilt `mateone` binary + static Web UI bundle from GitHub Releases,
# verifies SHA-256 checksums when present, and prints the `mateone start` quickstart.

MATEONE_REPO="${MATEONE_REPO:-mateai/mateone}"
MATEONE_VERSION="${MATEONE_VERSION:-latest}"
MATEONE_INSTALL_DIR="${MATEONE_INSTALL_DIR:-$HOME/.local/bin}"
MATEONE_SHARE_DIR="${MATEONE_SHARE_DIR:-$HOME/.local/share/mateone}"

detect_target() {
  local os arch
  os="$(uname -s)"
  arch="$(uname -m)"
  case "$os:$arch" in
    Darwin:arm64|Darwin:aarch64)
      echo "aarch64-apple-darwin"
      ;;
    Linux:x86_64|Linux:amd64)
      echo "x86_64-unknown-linux-gnu"
      ;;
    *)
      echo "Unsupported OS/arch combination: $os/$arch" >&2
      echo "Build from source with: cd rust && cargo build --release -p mateone-cli" >&2
      exit 1
      ;;
  esac
}

verify_sha256() {
  local sums_file="$1"
  local artifact_name="$2"
  local target_file="$3"

  if [[ ! -s "$sums_file" ]]; then
    return 0
  fi
  local expected
  expected="$(awk -v name="$artifact_name" '$2 == name || $2 == ("./" name) { print $1; exit }' "$sums_file")"
  if [[ -z "$expected" ]]; then
    return 0
  fi
  local actual=""
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$target_file" | awk '{print $1}')"
  elif command -v shasum >/dev/null 2>&1; then
    actual="$(shasum -a 256 "$target_file" | awk '{print $1}')"
  else
    echo "Warning: neither sha256sum nor shasum found; skipping checksum verification." >&2
    return 0
  fi
  if [[ "$actual" != "$expected" ]]; then
    echo "Checksum mismatch for $artifact_name: expected $expected, got $actual" >&2
    exit 1
  fi
  echo "Verified SHA-256 checksum for $artifact_name"
}

main() {
  local target base_url tmp_dir archive_name archive_path sums_path web_archive
  target="$(detect_target)"
  if [[ "$MATEONE_VERSION" == "latest" ]]; then
    base_url="https://github.com/${MATEONE_REPO}/releases/latest/download"
  else
    base_url="https://github.com/${MATEONE_REPO}/releases/download/${MATEONE_VERSION}"
  fi

  tmp_dir="$(mktemp -d)"
  trap 'rm -rf "$tmp_dir"' EXIT

  archive_name="mateone-${target}.tar.gz"
  archive_path="${tmp_dir}/${archive_name}"
  sums_path="${tmp_dir}/SHA256SUMS.txt"
  web_archive="${tmp_dir}/mateone-web-dist.tar.gz"

  echo "Installing MateOne (${MATEONE_VERSION}) for ${target}..."
  curl -fsSL "${base_url}/${archive_name}" -o "$archive_path"
  curl -fsSL "${base_url}/SHA256SUMS.txt" -o "$sums_path" 2>/dev/null || true
  verify_sha256 "$sums_path" "$archive_name" "$archive_path"

  mkdir -p "$MATEONE_INSTALL_DIR" "$MATEONE_SHARE_DIR"
  tar -xzf "$archive_path" -C "$tmp_dir"
  if [[ ! -f "${tmp_dir}/mateone" ]]; then
    echo "Expected 'mateone' binary inside ${archive_name}" >&2
    exit 1
  fi
  install -m 0755 "${tmp_dir}/mateone" "${MATEONE_INSTALL_DIR}/mateone"

  if curl -fsSL "${base_url}/mateone-web-dist.tar.gz" -o "$web_archive" 2>/dev/null; then
    verify_sha256 "$sums_path" "mateone-web-dist.tar.gz" "$web_archive"
    rm -rf "${MATEONE_SHARE_DIR}/web-dist"
    mkdir -p "${MATEONE_SHARE_DIR}/web-dist"
    tar -xzf "$web_archive" -C "${MATEONE_SHARE_DIR}/web-dist"
    echo "Installed Web UI bundle to ${MATEONE_SHARE_DIR}/web-dist"
  else
    echo "Note: prebuilt Web UI archive not found; run \`npm --prefix apps/web run build\` when running from a source checkout."
  fi

  echo ""
  echo "MateOne installed to: ${MATEONE_INSTALL_DIR}/mateone"
  case ":$PATH:" in
    *":${MATEONE_INSTALL_DIR}:"*) ;;
    *)
      echo "Add it to your PATH:"
      echo "  export PATH=\"${MATEONE_INSTALL_DIR}:\$PATH\""
      ;;
  esac
  echo ""
  echo "Start Personal Mode (zero Java, zero Node):"
  echo "  mateone start --open"
}

main "$@"
