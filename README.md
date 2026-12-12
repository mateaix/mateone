# MateOne

**English** · [简体中文](README.zh-CN.md)

**MateOne** is an open-source (Apache-2.0) **Rust + DDD Java + React 19** multi-platform AI Agent backend and workspace engineered for **1:1 functional parity with Cindy**, followed by enterprise-grade secondary upgrades.

## Tech Stack & Architecture

- **Java 21 Control Plane (`java/`, 4-Layer DDD)**
  - **Spring Boot 4.2.0** + **Spring AI 2.1.0** + **AgentScope Java 2.0.3** (`agentscope-core`, `agentscope-harness`)
  - **MyBatis-Plus 4 (`3.5.19`)** + **Flyway (`12.11`)** + H2 (zero-config dev/test) & PostgreSQL/MySQL (production)
  - Strict 4-layer DDD modules: `mateone-domain` (pure domain, zero framework deps) → `mateone-application` (use cases & ports) → `mateone-infrastructure` (persistence, security, Spring AI, AgentScope, Rust bridge adapters) → `mateone-interfaces` (REST/SSE/WS controllers)
- **Multi-Platform High-Performance Rust Engine (`rust/`)**
  - Dependency-inverted workspace modeled after `agent-desktop`: `collections` (Zed-inspired `FxHashMap`, `SmallVec`, `parking_lot`, zero-copy `Bytes`, `BoundedRingBuffer`, `StringInterner`), `core` (`PlatformAdapter`, wire protocols, `en`-primary `i18n`, Dark/Light/OLED `theme`), `macos`, `windows`, `linux`, `mobile`, `ffi` (`cdylib`/`staticlib` + `include/mateone.h`), and `wasm`.
- **Latest React 19 Frontend (`apps/web/`)**
  - React 19 + Vite 8 + Tailwind CSS 4 + TypeScript, featuring **English (`en`) primary i18n** (`en`, `zh-CN`, `ja`, `es`) and native **Dark Mode** (`mateone-dark`, `mateone-midnight-oled`, `mateone-high-contrast-dark`, `mateone-light`, `system`).

## Quick Start

```bash
# Run architecture guards + Rust tests + Java DDD tests + React 19 build
make test
```

Run services locally:
```bash
# Terminal 1: Java DDD Control Plane (:8080, H2 zero-config)
make run-java

# Terminal 2: Rust LLM Bridge (:8081, from Round 2)
make run-bridge

# Terminal 3: React 19 UI (:5173 -> proxies /api to :8080)
make dev-web
```
