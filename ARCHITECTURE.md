# MateOne System Architecture

MateOne adopts a **Dual-Plane Cindy-Parity Architecture**: a **Remote-Deployable Java 21 DDD Control Plane** (Spring Boot 4.2 + Spring AI 2.1 + AgentScope 2.0.3 + MyBatis-Plus 4) paired with a **Local-First Multi-Platform Rust Engine** and **React 19 + Tauri v2 Desktop Client**.

```text
+-----------------------------------------------------------------------------+
|       Client Layer: Tauri v2 Desktop (apps/desktop/) + React 19 (apps/web/)  |
|       Dual-Plane Router (Hybrid / Remote Backend Only / Local Offline)      |
+------------------------+------------------------------------+---------------+
                         | Control Plane (CORS REST / SSE)    | Local Execution Plane (Loopback HTTP/WS)
                         v                                    v
+--------------------------------------------+   +----------------------------+
| Remote/Cloud Java Control Plane (:8080)    |   | Local Rust Engine (:8081..4)|
| (docker-compose.backend.yml)               |   | (Supervised by Tauri/CLI)  |
|  1. mateone-interfaces (REST, CorsConfig)  |   |  - llm-bridge   (:8081)    |
|  2. mateone-application (Use Cases, Ports) |   |  - agent-runtime(:8082)    |
|  3. mateone-domain (Zero-Framework Core)   |   |    * Local Files / Git     |
|  4. mateone-infrastructure (MyBatis,       |   |    * Local Shell / Harnesses
|     Flyway PostgreSQL/H2, JJWT, Spring AI) |   |  - relay        (:8083)    |
+--------------------------------------------+   |  - mcp-gateway  (:8084)    |
                                                 |  - cores/ffi/wasm          |
                                                 +----------------------------+
```

## Dual-Plane Responsibility Split (Cindy Parity)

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
