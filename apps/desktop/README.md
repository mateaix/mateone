# MateOne Desktop (Tauri v2)

Native multi-platform desktop wrapper for MateOne (macOS / Windows / Linux).

## What It Bundles
- Loads the prebuilt React 19 workbench (`apps/web/dist` in release builds, `http://127.0.0.1:5173` in dev).
- Supervises the bundled `mateone` 4-service Rust sidecar (`:8081` LLM Bridge, `:8082` Agent Runtime, `:8083` Relay, `:8084` MCP Gateway) automatically when not already running externally.
- Includes signed Ed25519 in-app auto-updates (`tauri-plugin-updater`) via GitHub Releases (`latest.json`) with Gitee fallback (`docs/releases/latest-gitee.json`). Note: `v0.1.0 → v0.2.0` requires a one-time direct installer install; starting from `v0.2.0`, automatic in-app upgrades are supported.
- Supports both **Zero-Java Personal Mode** (files, Git diffs, 30 local CLIs, Ollama/Magpie, local memory, and persistent background Cron schedules) and **Hybrid Team Mode** connected to a Java control plane (such as `http://127.0.0.1:18080` or `https://your-team-host.example.com`).

## Run and Package
Start with [desktop setup](../../docs/content/en/start/desktop.md) for development, or follow [PACKAGING.md](PACKAGING.md) and [CODESIGNING.md](CODESIGNING.md) for fixed multi-platform `0.2.0` builds, macOS Developer ID signing, notarization, and post-build cache cleanup:

```bash
# Build macOS (signed arm64/x64), Windows (x64 NSIS), Linux (x64), generate SHA256SUMS.txt, and clean caches
bash scripts/desktop-release.sh --all

# Publish v0.2.0 installers & curated notes to GitHub Releases (and sync tag to Gitee/origin)
bash scripts/desktop-publish-github.sh --push-tags --tag=v0.2.0 --notes-lang=en
```

See the curated release notes ([English](../../docs/releases/en/0.2.0.md) · [简体中文](../../docs/releases/zh-CN/0.2.0.md)) and the multilingual [desktop packaging guide](../../docs/content/en/engineering/packaging.md).

On launch, the desktop shell checks `:8081` and `:8082` before spawning a new daemon; verify [all four services](../../docs/content/en/engineering/architecture.md) on a clean machine and [back up `~/.mateone/`](../../docs/content/en/engineering/storage.md) before upgrading.

[GitHub project](https://github.com/mateaix/mateone) · [Desktop releases](https://github.com/mateaix/mateone/releases)
