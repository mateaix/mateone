# Architecture

Team chats can work while `/diff` fails. Follow the request to find out which computer needs access to the repository.

## Window and workspace

Tauri loads React from port 5173 in development and embedded assets after installation. IPC reports desktop status and restarts the managed engine. Files, Git and model calls use HTTP through `apps/web/src/lib/localRuntime.ts`.

![Green shows process management, orange local requests and blue backend traffic.](../../../public/diagrams/en-desktop.png)

[SVG](../../../public/diagrams/en-desktop.svg) · [PNG](../../../public/diagrams/en-desktop.png)

## Engine lifecycle

`apps/desktop/src-tauri/src/lib.rs` skips launch if both 8081 and 8082 accept connections. This checks neither identity nor the other ports. Otherwise it tries `MATEONE_CLI_BIN`, a sibling executable, source builds (release then debug) and PATH. On exit or restart it stops only its own child. Check any occupied port before launching a second daemon.

## Four services

A single `mateone daemon` serves the four services below on the unified default ports **8081–8084** across desktop, CLI, and containers. Running `mateone start` also serves the Web UI on port **5173** and injects the active ports into the page automatically.

- 8081 llm-bridge discovers models and adapts provider protocols.
- 8082 agent-runtime handles files, Git, CLI tools and local storage.
- 8083 relay handles pairing and device presence.
- 8084 mcp-gateway lists and invokes MCP tools.

```bash
curl -fsS http://127.0.0.1:8081/health
curl -fsS http://127.0.0.1:8082/health
curl -fsS http://127.0.0.1:8083/health
curl -fsS http://127.0.0.1:8084/health
```

A healthy bridge cannot confirm access to a repository. Check 8082 and directory permissions separately.

## From diff to review

Local and hybrid modes first ask Runtime for Git data. Local mode reports failures directly. Some hybrid operations can fall back to the backend, which needs its own checkout. With `/review` the unstaged diff enters the model request and may leave the device when using a cloud model.

Java manages accounts, team chats and workflows. Its own Rust clients resolve loopback on the server.

![The workspace and Java can reach different Rust instances.](../../../public/architecture.png)

[SVG](../../../public/architecture.svg) · [PNG](../../../public/architecture.png)

## Trace the code

In `java/` follow mateone-interfaces → mateone-application → mateone-domain. Infrastructure supplies storage and Rust clients. For local routing start with `apps/web/src/lib/api.ts` and `localWorkspaceStore.ts`, then `rust/crates/agent-runtime/src/server.rs`. See [Desktop packaging](packaging.md) for the bundled engine.
