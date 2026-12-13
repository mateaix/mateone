# MateOne System Architecture

MateOne adopts a **Dual-Plane Architecture**: a **Remote-Deployable Java 21 DDD Control Plane** (Spring Boot 4.2 + Spring AI 2.1 + AgentScope 2.0.3 + MyBatis-Plus 4) paired with a **Local-First Multi-Platform Rust Engine** and **React 19 + Tauri v2 Desktop Client**.

[![Desktop process lifecycle and request routing](docs/public/diagrams/en-desktop.png)](docs/public/diagrams/en-desktop.svg)

[Trace a Git request](docs/content/en/engineering/architecture.md) · [Build an installer](docs/content/en/engineering/packaging.md) · [Locate and back up chats](docs/content/en/engineering/storage.md)

## Desktop request paths

| Question | Source | Behavior |
| --- | --- | --- |
| What ships with the app? | `apps/desktop/src-tauri/tauri.conf.json` | Tauri embeds the React build and bundles the target-specific mateone executable. |
| Who owns the daemon? | `apps/desktop/src-tauri/src/lib.rs` | Open ports 8081 and 8082 suppress startup. The shell stops only its own child. |
| Where does Git run? | `apps/web/src/lib/localRuntime.ts` | Local and hybrid operations try the local runtime first. A backend fallback needs a checkout accessible to that backend. |
| Where do chats live? | `apps/web/src/lib/localWorkspaceStore.ts` and `rust/crates/agent-runtime/src/local_store.rs` | Local mode or a desktop with an empty backend URL routes supported requests to local storage. Browser fallback records can exist outside the Runtime file. |

## Dual-Plane Responsibility Split

1. **Remote Backend Plane (`java/` + `docker-compose.backend.yml`)**:
   - Auth/JWT (`CorsConfig` + `JwtAuthFilter`), Multi-Tenant Orgs & Audit Logs, Subscriptions & Provider Catalog metadata, Conversations/Inbox history, Automations Scheduler, Long-Term Memory, IM Bots & Webhooks, and Team Relay Registry.
2. **Desktop & Local Execution Plane (`apps/desktop/` + `rust/` + `apps/web/src/lib/localRuntime.ts`)**:
   - Workspace File Browser, Git Context/Diff, Sandboxed Shell Execution, Local CLI Harness detection (`claude`, `codex`, `pi`), and Local LLM Probing (`Magpie :3425`, `Ollama :11434`, `LM Studio :1234`) execute directly against the user's **Local Rust Daemon** without requiring remote server filesystem access.
   - Supports seamless switching across **Hybrid**, **Remote Backend Only**, and **Local Offline** modes.

## Enforced Architectural Boundaries (`scripts/check_architecture.py`)

1. **Rust Dependency Inversion**: `mateone-core` never depends on `macos`, `windows`, `linux`, `mobile`, `ffi`, or `wasm`.
2. **Java DDD Isolation**:
   - `mateone-domain` contains ZERO Spring, MyBatis, Servlet, or AgentScope imports.
   - `mateone-application` never imports `mateone-infrastructure`, `mateone-interfaces`, or MyBatis-Plus.
3. **Secret Hygiene**: Zero plaintext credentials or private keys in repository source.
