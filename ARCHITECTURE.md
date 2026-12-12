# MateOne System Architecture

MateOne combines a **4-layer DDD Java 21 backend** (Spring Boot 4.2 + Spring AI 2.1 + AgentScope 2.0.3 + MyBatis-Plus 4), a **multi-platform high-performance Rust engine**, and a **React 19 frontend**.

```text
+-----------------------------------------------------------------------------+
|             Multi-Platform Clients (React 19 Web, macOS/Win/Linux FFI,      |
|                iOS/Android Mobile FFI, WASM, CLI, 7 IM Platforms)           |
+-------------------------------------+---------------------------------------+
                                      | HTTP REST / SSE / WebSocket
                                      v
+-----------------------------------------------------------------------------+
|                 Java 21 DDD Control Plane (Spring Boot 4.2, :8080)          |
|  1. mateone-interfaces     (REST/SSE Controllers, Filters, Boot 4.2 Tests)  |
|  2. mateone-application    (Use Cases, Commands/Queries, Outbound Ports)    |
|  3. mateone-domain         (Pure Domain Models, Services — ZERO Frameworks)  |
|  4. mateone-infrastructure (MyBatis-Plus 4, Flyway, Spring AI 2.1,          |
|                             AgentScope 2.0.3 Harness, JJWT, Rust Client)    |
+-------------+-------------------------------------------------+-------------+
              | Internal HTTP / SSE / FFI                       | JDBC (Flyway + MyBatis-Plus)
              v                                                 v
+-----------------------------------------------+   +-------------------------+
|    Rust Multi-Platform Engine Plane (rust/)   |   | PostgreSQL / H2 (V1+)   |
|  - crates/collections (FxHash, RingBuf, Bytes)|   +-------------------------+
|  - crates/core        (PlatformAdapter, i18n, |
|                        theme, wire protocols) |
|  - crates/macos | windows | linux | mobile    |
|  - crates/ffi         (C ABI cdylib/mateone.h)|
|  - crates/wasm        (Browser/Edge facade)   |
|  - crates/llm-bridge  (:8081) SSE bridges     |
|  - crates/agent-runtime(:8082) Harness/Git    |
|  - crates/relay       (:8083) WS/SSH/AgentNet |
|  - crates/mcp-gateway (:8084) MCP/Ghost       |
|  - crates/cli         (Daemon / CLI)          |
+-----------------------------------------------+
```

## Enforced Architectural Boundaries (`scripts/check_architecture.py`)

1. **Rust Dependency Inversion**: `mateone-core` never depends on `macos`, `windows`, `linux`, `mobile`, `ffi`, or `wasm`.
2. **Java DDD Isolation**:
   - `mateone-domain` contains ZERO Spring, MyBatis, Servlet, or AgentScope imports.
   - `mateone-application` never imports `mateone-infrastructure`, `mateone-interfaces`, or MyBatis-Plus.
3. **English-Primary i18n & Dark Mode**: `en` is canonical everywhere; `mateone-dark` is the default theme across Rust, Java, and React 19.
4. **Secret Hygiene**: Zero plaintext credentials or private keys in repository source.
