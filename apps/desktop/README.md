# MateOne Desktop (Tauri v2)

Native multi-platform desktop wrapper for MateOne (macOS / Windows / Linux).

## Responsibilities (Cindy Electron Main-Process Parity in Rust)
- Loads the React 19 UI (`http://127.0.0.1:5173` in dev, `apps/web/dist` in release builds).
- Supervises the local `mateone-cli` 4-service Rust daemon (`:8081` LLM Bridge, `:8082` Agent Runtime, `:8083` Relay, `:8084` MCP Gateway) when not already running externally.
- Connects to either a **Remote Java Control Plane** (`https://api.mate.vip` / custom LAN or cloud URL) or local Java (`http://127.0.0.1:18080`) while executing workspace files, git, terminal, and Ollama/Magpie probing locally on the user's machine.

## Quick Commands
```bash
# Build local Rust daemon first
cargo build --manifest-path ../../rust/Cargo.toml -p mateone-cli

# Run desktop app in development
npm install
npm run dev

# Package installer (.app/.dmg/.msi/.deb)
npm run build
```
