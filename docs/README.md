# MateOne Documentation Center / MateOne 文档中心

Welcome to the official MateOne documentation hub. MateOne is an open-source (Apache-2.0) **L5 Human-AI Symbiotic Workspace** combining a **local-first Rust execution engine**, a **Java 21 4-layer DDD control plane**, and a **React 19 + Tauri v2 client**.

欢迎来到 MateOne 文档中心。本目录按「文明愿景与复盘」「终端用户指南」「CLI 与本地桥梁」「部署与工程规范」四个维度，帮助不同角色的读者在 5 分钟内上手并在生产环境稳定运行 MateOne。

---

## 1. Vision & Retrospective / 愿景与全局复盘

- [**L5 Civilization Vision & Value (`VISION_L5.md`)**](VISION_L5.md)
  *Why the shift from L1 chatbots / L3 copilots to L5 symbiotic digital workforces matters, MateOne's 5 architectural axioms, and concrete empowerment across Super-Individuals, Engineering Teams, and Sovereign Enterprises.*
  （阐述从 L1 到 L5 人机共生文明的范式跃迁、五大架构公理与三大用户群体的价值赋能。）
- [**Full Capability & Engineering Retrospective (`RETROSPECTIVE.md`)**](RETROSPECTIVE.md)
  *A grounded retrospective across the 100-round foundation and post-v1.0.0 leapfrog sprints: 13 Rust crates, 29 Java DDD controllers, 15 React 19 views, 70 providers / 1,971 models, 12 CLIs, and verified latency/E2E benchmarks.*
  （百轮基座与多轮深化后的全景功能复盘：模块资产盘点、ACP 热池与多轮浏览器实测数据、工程经验沉淀。）

## 2. User & Operator Guides / 用户与极客操作手册

- [**Comprehensive User Guide (`USER_GUIDE.md`)**](USER_GUIDE.md)
  *Hands-on guide to `/chat`, Arena PK side-by-side battles, all 11 `/` slash commands, `@` context mentions, `/connect` conversational concierge, Model Center, Orca Teams, Workflow DAGs, Scheduler, Goals, Graph Memory, PR Auto-Review, and 7-platform IM Hub.*
  （覆盖会话工作台、对比 PK、全部 `/` 命令与 `@` 上下文、对话式 `/connect` 接入、模型池、Orca 舰队、DAG 编排、定时/目标/图谱记忆/PR/IM 全模块操作。）
- [**12 Local CLIs & Rust Bridge Guide (`CLI_AND_BRIDGE.md`)**](CLI_AND_BRIDGE.md)
  *Complete matrix for all 12 CLI peers (`kimi-code`, `opencode`, `gemini-cli`, `qoder`, `qwen-code`, `iflow`, `codex`, `claude-code`, `cursor-agent`, `codebuddy`, `trae`, `pi`), 180s ACP warm process pooling, deep auth probing, and OpenAI / Anthropic / Gemini local Bridge translation.*
  （详解 12 大海内外 CLI 引擎协议、ACP 常驻热进程池、毫秒级无鉴权拦截与 `llm-bridge` 多协议本地代理转发原理。）
- [**Deployment, Desktop & Operations (`DEPLOYMENT.md`)**](DEPLOYMENT.md)
  *Local development loop, Tauri v2 desktop builds, full-stack `docker-compose.yml`, split SaaS backend `docker-compose.backend.yml`, security environment secrets, and `.harness` verification gates.*
  （本地开发环境搭建、Tauri v2 桌面端、全栈容器与云端 SaaS 控制面分离部署、生产密钥与 `.harness` 运维门禁。）

## 3. Architecture, API & Engineering Standards / 架构、接口与工程规范

- [**Dual-Plane System Architecture**](../ARCHITECTURE.md) — Control plane vs. execution plane boundaries and enforced dependency rules.
- [**API & CLI Reference**](API.md) — `mateone` CLI commands (`probe`, `headless`, `bridge`, `runtime`, `relay`, `mcp`, `daemon`) and Java REST/SSE endpoints.
- [**Phase VI Enterprise Upgrades**](UPGRADES.md) — EWMA router & circuit breaker, trigram semantic cache, zero-trust sandbox policy, SHA-256 audit hash chain, DAG engine, and Graph + Vector temporal-decay memory.
- [**UI Design Spec**](UI_DESIGN_SPEC.md) — Warm-paper & obsidian monochrome design system, layout alignment invariants, and 60fps streaming spec.
- [**Feature Capability Matrix**](../FEATURE_PARITY_MATRIX.md) — Subsystem-by-subsystem inventory across Rust crates, Java DDD bounded contexts, and React 19 views.
- [**`.harness` Engineering Constitution**](../.harness/README.md) — Machine-enforced architectural, coding, testing, and benchmark contracts (`make harness`, `make harness-bench`, `make harness-full`).
