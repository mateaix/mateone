# MateOne Desktop (Tauri v2)

Native multi-platform desktop wrapper for MateOne (macOS / Windows / Linux).

## Responsibilities (Local Main-Process & Sidecar in Rust)
- Loads the React 19 UI (`http://127.0.0.1:5173` in dev, `apps/web/dist` in release builds).
- Supervises the local `mateone-cli` 4-service Rust daemon (`:8081` LLM Bridge, `:8082` Agent Runtime, `:8083` Relay, `:8084` MCP Gateway) when not already running externally.
- Connects to either a **Remote Java Control Plane** (`https://api.mate.vip` / custom LAN or cloud URL) or local Java (`http://127.0.0.1:18080`) while executing workspace files, git, terminal, and Ollama/Magpie probing locally on the user's machine.

## Run and package

Start with [desktop setup](../../docs/content/en/start/desktop.md) for development. Follow [desktop packaging](../../docs/content/en/engineering/packaging.md) to stage the engine and test an installer.

The launcher skips startup when both 8081 and 8082 accept connections. Check [all four services](../../docs/content/en/engineering/architecture.md) on a clean machine before distributing the app. [Back up local data](../../docs/content/en/engineering/storage.md) before upgrading.

[GitHub project](https://github.com/mateaix/mateone) · [Desktop releases](https://github.com/mateaix/mateone/releases)

Both public URLs currently return 404. Use an existing checkout to build locally.
