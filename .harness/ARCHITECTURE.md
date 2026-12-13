# Architecture Constraints

MateOne operates a **Dual-Plane Architecture** combining a remote-deployable Java 21 DDD Control Plane with a local-first Rust Multi-Platform Engine and React 19 + Tauri v2 client.

## 1. Java 21 4-Layer DDD Isolation

Strict dependency direction:

```
mateone-interfaces  ──▶  mateone-application  ──▶  mateone-domain
         │                       │
         └──────────▶  mateone-infrastructure (implements domain/app ports)
```

- **`mateone-domain`**: Pure domain models, value objects, domain policies, and repository/port interfaces.
  - Forbidden imports: `org.springframework.*`, `com.baomidou.*`, `jakarta.servlet.*`, `io.agentscope.*`, `vip.mate.mateone.application.*`, `vip.mate.mateone.infrastructure.*`, `vip.mate.mateone.interfaces.*`.
- **`mateone-application`**: Orchestration use cases and application ports (`OpenSourceCatalogPort`, etc.).
  - Forbidden imports: `com.baomidou.*`, `jakarta.servlet.*`, `vip.mate.mateone.infrastructure.*`, `vip.mate.mateone.interfaces.*`.
- **`mateone-infrastructure`**: Adapters (MyBatis-Plus mappers, Spring AI / AgentScope adapters, IM webhooks, Rust HTTP clients, classpath catalog loaders, Flyway migrations).
- **`mateone-interfaces`**: REST / SSE controllers, JWT auth filters, request/response DTO validation.

## 2. Rust Multi-Platform Dependency Inversion

- `rust/crates/core` is strictly platform-neutral (`PlatformAdapter` trait, wire protocols, i18n, theme tokens).
- `mateone-core/Cargo.toml` **must never** depend on platform/binding crates: `mateone-macos`, `mateone-windows`, `mateone-linux`, `mateone-mobile`, `mateone-ffi`, or `mateone-wasm`.
- OS-specific paths, keychains, and notifications belong in `macos`, `windows`, `linux`, and `mobile` adapters.

## 3. Catalog Single-Source Sync

- Rust ([providers_catalog.json](../rust/crates/llm-bridge/catalog/providers_catalog.json)) and Java ([providers_catalog.json](../java/mateone-infrastructure/src/main/resources/catalog/providers_catalog.json)) built-in provider catalogs **must remain byte-identical** and contain at least `70` providers and `1,900` models.
- [opensource_marketplace.json](../java/mateone-infrastructure/src/main/resources/catalog/opensource_marketplace.json) is the bundled catalog source for plugins (`>= 12`), Markdown slash skills (`>= 10`), and MCP templates (`>= 8`).

## 4. Flyway Migration Discipline

- Migrations under `java/mateone-infrastructure/src/main/resources/db/migration/` must use strictly monotonic unique prefixes (`V1__...`, `V2__...`, ...).
- Never duplicate a version prefix or edit an already-released migration file; add a new `V<N+1>__*.sql` file instead.
