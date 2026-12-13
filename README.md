# MateOne

**English** · [简体中文](README.zh-CN.md)

> **Operating System for L5 Human-AI Symbiotic Civilization**
>
> **Open-Source (Apache-2.0) · Rust + Java 21 (4-Layer DDD) + React 19 + Tauri v2**

As artificial intelligence crosses from **L1 isolated chatbots** and **L3 single-turn coding assistants** into **L5 Human-AI Symbiotic Civilization**, human leverage is no longer defined by how fast an individual types—it is defined by the **orchestration bandwidth, institutional memory, sovereignty, and constitutional safety** of the digital civilization working alongside them.

**MateOne** is built for that inflection point. It unifies a **local-first, ultra-fast Rust execution engine**, an **enterprise-grade Java 21 4-layer DDD control plane**, and a **calm, distraction-free React 19 + Tauri v2 studio** so one creator, one engineering team, or one sovereign enterprise can command heterogeneous frontier clouds, local open-weight models, and **12 local coding CLIs** inside a single, verifiable, compounding workspace.

---

## Why MateOne? Five Defining Breakthroughs

### 1. Dual-Plane Intelligence Sovereignty (Cloud Orchestration × Local Execution)
- **Zero lock-in, zero forced exposure**: MateOne separates **Orchestration & Governance** (Java 21 Spring Boot 4.2 + Spring AI 2.1 + AgentScope 2.0.3 + MyBatis-Plus 4 + Flyway PostgreSQL/H2) from **Compute, Code & Credential Execution** (13-crate Rust engine + Tauri v2 desktop).
- **Three seamless operating topologies**:
  - **Hybrid Mode**: Cloud SaaS account, multi-tenant collaboration, scheduler & IM relays run remotely while your files, Git diffs, local LLMs (`Ollama` / `Magpie` / `LM Studio`), and CLI agents execute on your own machine.
  - **Remote Backend Only**: Headless cloud SaaS with managed model credits, RBAC, and Web/mobile access.
  - **Local Offline Mode**: Zero external telemetry—run completely air-gapped on local weights and local storage.

### 2. Universal Protocol Singularity (70+ Providers · 1,971 Models · 12 CLIs)
- **Every model, every protocol, one router**: Built-in catalog of **70 model providers and 1,971 models**, auto-discovered local engines (`Ollama :11434`, `Magpie :3425`, `LM Studio :1234`), subscription failover pools, and an EWMA + circuit-breaking **Smart LLM Router** with trigram semantic cache.
- **12 Local Coding CLIs, Unified**:
  - **6 ACP v1 stdio CLIs with 180s warm process pooling**: `kimi-code`, `opencode`, `gemini-cli`, `qoder`, `qwen-code`, `iflow` (reuse running processes in tens of milliseconds; real-time thinking & tool timelines).
  - **Persistent `app-server` JSON-RPC**: `codex`.
  - **Structured streaming CLIs**: `claude-code`, `cursor-agent`, `codebuddy`, `trae`, `pi`.
- **Rust Multi-Protocol `llm-bridge` (`:8081` / `:4900`)**: Live protocol translation across **OpenAI (`/v1/chat/completions`, `/v1/responses`)**, **Anthropic (`/v1/messages`)**, and **Google Gemini (`/v1beta/models/{*rest}`)**—enabling even unauthenticated CLIs (`gemini-cli`, `kimi-code`, `opencode`, `claude-code`) to route straight to your local Ollama/Magpie or managed Bridge keys cleanly.

### 3. Collective Swarm Intelligence & Real-Time Adversarial Arena
- **Side-by-Side Arena PK (`对比 PK`)**: Pit any two models, local engines, or CLI agents against each other on the exact same prompt with synchronized streaming, latency badges, and side-by-side comparison.
- **Orca Parallel Agent Fleets (`/orca`)**: Spawn multi-agent developer teams with role prompts, saved topologies, attention escalation, Git worktree isolation, and live subagent transcripts.
- **Visual Workflow DAG (`/workflows`)**: Kahn-validated acyclic execution graphs with parallel wave scheduling and human-in-the-loop `WAITING_APPROVAL` checkpoints.

### 4. Compounding Institutional Memory & 24/7 Autonomous Operations
- **Hybrid Graph + Vector + Temporal-Decay Memory (`/memory`)**: Cross-session insight distillation builds `FOLLOWS` knowledge edges and blends 64-dim vector similarity, FTS, and time-decay scoring so intelligence compounds instead of resetting every chat.
- **Always-On Digital Workforce**: Cron/interval & webhook-triggered **Automations (`/scheduler`)**, **Long-Horizon Session Goals (`/goals`)**, **GitHub/GitLab PR Auto-Review (`/prs`)**, **7-Platform IM Hub (`/im`**: Feishu, DingTalk, WeCom, WeChat iLink, Slack, Telegram, Discord), and **Device Link / SSH Relay (`/devices`)**.
- **Built-in `/connect` Setup Concierge**: Connect IM bots, API keys, remote backends, or scan local runtimes directly through natural conversation.

### 5. Constitutional Zero-Trust Governance & `.harness` Engineering Law
- **Runtime Sandboxing & Cryptographic Traceability**: Lexical path/shell/domain policies (`SandboxPolicyEngine`), FNV-1a tool execution traces, SHA-256 hash-chained security audit logs (`/api/v1/audit/verify`), multi-tenant RBAC (`OWNER` / `ADMIN` / `MEMBER` / `BOT` / `VIEWER`), scoped `mo_live_*` API keys, token-bucket rate limiting, and AES-256-GCM secret vaults.
- **Automated `.harness/` Enforcement**: Eight continuous gates verify Rust dependency inversion, Java 4-layer DDD isolation, zero native `<select>` regressions, provider catalog byte-parity, Flyway monotonicity, clean-room hygiene, SSE no-buffering headers, and live latency SLOs.

---

## Who MateOne Empowers

| Horizon | Core Empowerment | Key Capabilities Used |
| --- | --- | --- |
| **L5 Super-Individual** | Turn 1 human mind into a multi-CLI, multi-model research & engineering battalion running 24/7 with zero vendor tax. | `/chat` Arena PK, 12 Local CLIs + Warm ACP Pool, `Rust Bridge` -> Ollama/Magpie, `@` File/Diff/Memory context, `/connect` Concierge, Session Goals |
| **High-Velocity Team** | Eliminate fragmented context and manual PR/ops toil; turn every commit, PR, and IM thread into shared graph memory. | Orca Agent Teams, Git Worktree Isolation, GitHub/GitLab PR Auto-Review, 7-Platform IM Hub, Visual Workflow DAGs, Cron/Webhook Automations |
| **Sovereign Enterprise / SaaS Operator** | Deploy a multi-tenant AI control plane with managed credits while letting staff keep code, keys, and local inference inside private networks. | Split `docker-compose.backend.yml` SaaS Plane, Hybrid Routing, RBAC + Scoped API Keys, SHA-256 Audit Chain, AES-256-GCM Vault, EWMA Router + Circuit Breakers |

---

## Dual-Plane Architecture

```text
+-----------------------------------------------------------------------------------+
|         Client Surface: Tauri v2 Desktop (apps/desktop/) + React 19 (apps/web/)   |
|         60fps rAF Streaming · KaTeX · Mermaid · Diff/Terminal Drawer · Dual-Plane |
+-----------------------------+-----------------------------------+-----------------+
                              | Control Plane REST / SSE          | Local Loopback
                              v                                   v
+----------------------------------------------+   +--------------------------------+
| Java 21 Control Plane (:8080 / :18080)       |   | Rust Execution Engine          |
| (4-Layer Strict DDD: Domain -> App -> Infra  |   | (:8081-8084 dev / :4900-4903)  |
|  -> Interfaces, Flyway V1..V5, Spring AI 2.1)|   | - llm-bridge   (:8081 / :4900) |
| - Auth, Tenants, RBAC, SaaS Credits Wallet   |   |   OpenAI/Anthropic/Gemini proxy|
| - 70 Providers / Vault, Smart Subscriptions  |   | - agent-runtime(:8082 / :4901) |
| - Sessions, Orca, PRs, Scheduler, Goals      |   |   12 CLIs, ACP Pool, Git, Exec |
| - Graph+Vector Memory, Workflow DAG, IM Hub  |   | - relay        (:8083 / :4902) |
| - SHA-256 Audit Chain, SSE Event Bus         |   | - mcp-gateway  (:8084 / :4903) |
+----------------------------------------------+   | - core/collections/ffi/wasm    |
                                                   +--------------------------------+
```

---

## Quick Start

### 1. Local Development (Zero-Config H2 + Loopback Rust Engine)

```bash
# 1. Verify architecture, static hygiene gates, Rust & Java suites, and React 19 build
make test

# 2. Terminal 1 — Rust Unified Daemon (Bridge :8081, Runtime :8082, Relay :8083, MCP :8084)
cd rust && cargo run -p mateone-cli -- daemon --bridge-port 8081 --runtime-port 8082 --relay-port 8083 --mcp-port 8084

# 3. Terminal 2 — Java 21 DDD Control Plane (zero-config H2)
cd java && mvn -DskipTests install && SERVER_PORT=18080 MATEONE_DEPLOYMENT_MODE=backend mvn -pl mateone-interfaces spring-boot:run

# 4. Terminal 3 — React 19 Web UI (:5173 -> proxies /api to Java backend)
VITE_API_TARGET=http://127.0.0.1:18080 npm --prefix apps/web run dev -- --host 127.0.0.1 --port 5173
```

### 2. Full-Stack Docker Compose (PostgreSQL + Rust + Java + Web)

```bash
docker compose up --build -d
# Web UI: http://127.0.0.1:3000 | Java Control Plane: :8080 | Rust Engine: :4900-4903
```

### 3. Split SaaS Backend Deployment (Remote Control Plane + Desktop/Local Clients)

```bash
docker compose -f docker-compose.backend.yml up --build -d
# Optional cloud Rust worker profile:
docker compose -f docker-compose.backend.yml --profile cloud-rust up --build -d
```

---

## Documentation Hub (`docs/` & `.harness/`)

| Document | Audience | Purpose |
| --- | --- | --- |
| [**Documentation Center**](docs/README.md) | All Users | Complete map of vision, user guides, CLI/Bridge internals, and engineering specs |
| [**L5 Civilization Vision & Value**](docs/VISION_L5.md) | Founders, Architects, Users | Why L5 Symbiotic Intelligence changes human leverage & MateOne's 5 core pillars |
| [**Capability Retrospective**](docs/RETROSPECTIVE.md) | Engineers, Contributors | Comprehensive retrospective of 100+ evolution rounds, architecture, and verified benchmarks |
| [**User Guide**](docs/USER_GUIDE.md) | End Users & Teams | Step-by-step handbook for `/chat`, Arena PK, `/`, `@`, `/connect`, Models, Orca, Workflows, Goals, Memory & IM |
| [**CLI & Rust Bridge Guide**](docs/CLI_AND_BRIDGE.md) | Power Users & Developers | Deep dive into all 12 local CLIs, warm ACP pooling, deep auth probes & local Bridge routing |
| [**Deployment & Operations**](docs/DEPLOYMENT.md) | DevOps & SaaS Operators | Local dev, Tauri desktop, Docker full-stack, split SaaS backend & `.harness` gates |
| [**System Architecture**](ARCHITECTURE.md) | Architects | Dual-plane boundaries & enforced dependency rules |
| [**API & CLI Reference**](docs/API.md) | Integrators | REST endpoints, SSE streams, and `mateone` CLI commands |
| [**Enterprise Upgrades**](docs/UPGRADES.md) | Architects | Phase VI enterprise router, semantic cache, audit chain, DAG & graph memory |
| [**Feature Matrix**](FEATURE_PARITY_MATRIX.md) | Evaluators | Crate-by-crate and bounded-context capability matrix |
| [**Engineering Harness**](.harness/README.md) | Contributors & Agents | Automated quality gates (`make harness`, `make harness-bench`, `make harness-full`) |

## License

Apache-2.0 — see [LICENSE](LICENSE).
