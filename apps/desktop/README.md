# MateOne Desktop (Tauri v2)

Native multi-platform desktop wrapper for MateOne (macOS / Windows / Linux).

## What It Bundles
- Loads the prebuilt React 19 workbench (`apps/web/dist` in release builds, `http://127.0.0.1:5173` in dev).
- Supervises the bundled `mateone` 4-service Rust sidecar (`:8081` LLM Bridge, `:8082` Agent Runtime, `:8083` Relay, `:8084` MCP Gateway) automatically when not already running externally.
- Supports both **Zero-Java Personal Mode** (files, Git diffs, 15 local CLIs, Ollama/Magpie, local memory, and persistent background Cron schedules) and **Hybrid Team Mode** connected to a Java control plane (such as `http://127.0.0.1:18080` or `https://your-team-host.example.com`).

## Run and Package
Start with [desktop setup](../../docs/content/en/start/desktop.md) for development, or follow [desktop packaging](../../docs/content/en/engineering/packaging.md) to stage the `mateone` sidecar and build `.dmg`, `.exe`, or `.deb` installers.

On launch, the desktop shell checks `:8081` and `:8082` before spawning a new daemon; verify [all four services](../../docs/content/en/engineering/architecture.md) on a clean machine and [back up `~/.mateone/`](../../docs/content/en/engineering/storage.md) before upgrading.

[GitHub project](https://github.com/mateaix/mateone) · [Desktop releases](https://github.com/mateaix/mateone/releases)
