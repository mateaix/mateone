# MateOne

[English](README.md) · **简体中文**

> **面向 L5 人类共生智能文明时代的多端 AI 协同操作系统**
>
> **完全开源（Apache-2.0） · Rust 高性能本地引擎 + Java 21 严格四层 DDD 控制平面 + React 19 + Tauri v2**

当人工智能从 **L1 单轮问答工具**、**L3 单智能体编程助手** 跨越向 **L5 人机共生智能文明** 时，个体、团队乃至组织的核心杠杆率，不再取决于单一模型的参数大小，而取决于人类能否以零摩擦的方式，**编排异构智能体军团、沉淀可复利演进的长期图谱记忆、掌控本地执行主权，并在宪章级的零信任边界内实现 24×7 自主运转**。

**MateOne** 正是为这一文明拐点而构建的开源底座。它将**本地优先的极速 Rust 执行引擎**、**企业级可云端部署的 Java 21 DDD 控制平面**，以及**极简克制的 React 19 + Tauri v2 工作台**融为一体——让一名超级个体、一支研发团队或一家主权企业，在一个统一工作台里同时调度全球云端大模型、本地私有权重（Ollama / Magpie / LM Studio）以及 **12 大国内外主流 CLI 智能体**。

---

## 核心特色：MateOne 为何实现代差级跃迁

### 1. 双平面智能主权（云端控制编排 × 本地极致执行）
- **控执分离，主权回归用户**：将「账户、租户、计费、会话资产、调度与企业治理」沉淀于 **Java 21 严格四层 DDD 控制面**（Spring Boot 4.2 + Spring AI 2.1 + AgentScope 2.0.3 + MyBatis-Plus 4 + Flyway PostgreSQL/H2）；将「源码读写、Git 上下文与 Worktree、受控终端、本地大模型探测、12 大 CLI 调度」留在用户本机的 **13-Crate Rust 执行引擎**（跨平台支撑 macOS / Windows / Linux / Mobile / FFI / WASM）。
- **三种运行拓扑一键无感切换**：
  - **Hybrid 混合模式（推荐）**：Java 后端部署在云端支撑 SaaS 协作与移动通知，代码库与本地模型/CLI 零上传直接在本地桌面执行。
  - **Remote Backend 纯云端 SaaS**：开箱使用平台托管的模型额度池与多租户企业协同。
  - **Local Offline 纯本地离线**：零外连、全本地权重运行，满足最高等级隐私与内网合规需求。

### 2. 全协议奇点接入（70 家供应商 · 1,971 个模型 · 12 大 CLI 一网打尽）
- **全域模型路由网**：内置 **70 家供应商 / 1,971 个模型目录**，自动扫描本机 `Ollama (:11434)`、`Magpie (:3425)`、`LM Studio (:1234)`，支持多订阅凭据额度池自动故障转移、以及基于 EWMA 延迟与三态熔断器（`Closed / Open / HalfOpen`）的 **Smart LLM Router** 与语义缓存。
- **12 大本地 CLI 统一协议栈**：
  - **6 大 ACP v1 stdio 引擎 + 180s 热进程池复用**：覆盖 `kimi-code`、`opencode`、`gemini-cli`、`qoder`、`qwen-code`、`iflow`，复用常驻子进程将二次对话启动压缩至数十毫秒，实时推送思考链（`thinking`）与工具调用时间线（`tool_call`）。
  - **持久 `app-server` JSON-RPC 引擎**：`codex`。
  - **结构化流式引擎**：`claude-code`、`cursor-agent`、`codebuddy`、`trae`、`pi`。
- **Rust `llm-bridge` 多协议实时翻译（`:8081` / `:4900`）**：原生双向翻译 **OpenAI（Chat Completions & Responses API）**、**Anthropic（`/v1/messages`）** 与 **Google Gemini（`/v1beta/models/{*rest}`）** 协议。即使本机尚未登录 `gemini-cli` / `kimi-code` / `opencode` / `claude-code`，一键切换至 **Rust Bridge 代理模式**即可由本地 Ollama / Magpie 或后端托管额度无缝驱动，告别“无官方账号即瘫痪”。

### 3. 群体协同智能与实时对抗进化场（Arena PK × Orca 舰队 × Workflow DAG）
- **双模/多 CLI 实时对比 Arena PK（`对比 PK`）**：同一问题并发驱动任意两个模型或 CLI 同屏流式作答，毫秒级延迟与质量高下立判。
- **Orca 多智能体协同舰队（`/orca`）**：一键组建架构师、研发、审查多角色并行的智能体小队，支持拓扑预设保存、注意力汇报流、`turn-change-set` 变更集与 Git Worktree 隔离防冲突。
- **可视化有向无环图编排（`/workflows`）**：基于 Kahn 拓扑环检测与波次并行执行，关键节点自动进入 `WAITING_APPROVAL` 人工审批检查点，让自动化既高并发又可控。

### 4. 时间复利的长期记忆与 24×7 自主数字员工
- **混合图谱 + 向量 + 时间衰减记忆（`/memory`）**：自动从跨会话执行中提炼知识洞察，构建 `FOLLOWS` 知识边，融合 64 维向量、全文检索（FTS）与时间衰减权重——用得越久，工作台越懂你的工程品味与决策偏好。
- **全天候自主闭环**：集成 Cron/Webhook **自动化巡检（`/scheduler`）**、长周期多阶段 **目标追踪（`/goals`）**、GitHub/GitLab **PR 自动跟进与审查（`/prs`）**、**7 大 IM 平台枢纽（`/im`**：飞书、钉钉、企业微信、微信 iLink、Slack、Telegram、Discord），以及加密跨端联动 **Device Link / SSH Relay（`/devices`）**。
- **对话即配置（`/connect` 引导智能体）**：拒绝繁琐表单，直接在对话输入 `/connect` 即可用自然语言接入飞书/钉钉机器人、模型 API、远程后端或扫描本地运行环境。

### 5. 宪章级零信任治理与 `.harness` 工程宪法
- **生产级安全底座**：`SandboxPolicyEngine` 词法路径/命令/HTTPS 域名白名单沙箱、FNV-1a 工具链路追踪、SHA-256 哈希防篡改安全审计链（`/api/v1/audit/verify`）、多租户 5 角色 RBAC、作用域受限 `mo_live_*` API Key、令牌桶限流与 AES-256-GCM 凭据金库。
- **`.harness/` 机器强制门禁**：内置 8 项自动化门禁，持续守护 Rust 依赖倒置、Java 严格四层 DDD 隔离、零原生 `<select>` 组件约束、前后端目录字节级同步、Flyway 单调迁移、Clean-room 纯净性、SSE 零缓冲头与端到端延迟 SLO。

---

## 为谁赋能：L5 文明视角下的价值跃迁

| 赋能主体 | 文明级价值跃迁 | 核心依托能力 |
| --- | --- | --- |
| **超级个体（L5 创造者）** | **一人成军**：一个大脑同时指挥 12 大本地 CLI 与百种云端/本地模型，用零成本本地权重与毫秒级热池完成过去一个团队的调研、编码与交付。 | `/chat` 60fps 流式工作台、Arena PK、12 CLI + ACP 热进程池、Rust Bridge 直连 Ollama/Magpie、`@` 上下文注入、`/connect`、长期目标 `/goals` |
| **高密度研发团队** | **集体记忆复利**：消灭人员流转与上下文碎片损耗；把每一次提交、代码 Diff、PR 审查与 IM 沟通沉淀为团队图谱记忆与自动化流水线。 | Orca 并行舰队、Git Worktree 隔离、PR 自动审查、7 平台 IM 枢纽、Workflow DAG 人工审批波次、跨会话知识蒸馏 |
| **主权企业 & SaaS 运营商** | **合规与开放兼得**：控制面可部署为云端多租户计费 SaaS，核心代码与私钥永远留驻员工桌面或内网集群，过程全链路审计可验。 | `docker-compose.backend.yml` 控制面分离、Hybrid 双平面路由、RBAC + 审计哈希链、AES-256-GCM 金库、EWMA 智能路由与熔断器 |

---

## 双平面系统架构

```text
+-----------------------------------------------------------------------------------+
|       多端交互层：Tauri v2 桌面端 (apps/desktop/) + React 19 (apps/web/)           |
|       60fps rAF 流式渲染 · KaTeX 公式 · Mermaid 图表 · 右侧 IDE 抽屉 · 双平面路由    |
+-----------------------------+-----------------------------------+-----------------+
                              | 控制平面 REST / SSE                | 本机环回调用
                              v                                   v
+----------------------------------------------+   +--------------------------------+
| Java 21 严格四层 DDD 控制平面 (:8080 / :18080) |   | Rust 高性能执行平面             |
| (Domain -> Application -> Infra ->           |   | (:8081-8084 开发 / :4900-4903) |
|  Interfaces, Flyway V1..V5, Spring AI 2.1)   |   | - llm-bridge   (:8081 / :4900) |
| - 身份鉴权 / 多租户 RBAC / SaaS 额度钱包      |   |   OpenAI / Anthropic / Gemini  |
| - 70 供应商目录 / 加密金库 / 订阅池           |   |   实时双向协议翻译与语义缓存     |
| - 会话归档 / Orca / PR / 定时调度 / 目标      |   | - agent-runtime(:8082 / :4901) |
| - 图谱+向量记忆 / DAG 工作流 / 7 端 IM 枢纽   |   |   12 大 CLI / ACP 热池 / Git/Exec|
| - SHA-256 安全审计链 / SSE 全域事件总线        |   | - relay        (:8083 / :4902) |
+----------------------------------------------+   | - mcp-gateway  (:8084 / :4903) |
                                                   | - core/collections/ffi/wasm    |
                                                   +--------------------------------+
```

---

## 快速上手

### 1. 本地全栈开发模式（零配置 H2 + 本机 Rust 引擎）

```bash
# 1. 运行 .harness 架构与纯净度门禁 + Rust/Java 测试 + React 19 构建
make test

# 2. 终端 1：启动 Rust 四合一守护进程 (Bridge :8081, Runtime :8082, Relay :8083, MCP :8084)
cd rust && cargo run -p mateone-cli -- daemon --bridge-port 8081 --runtime-port 8082 --relay-port 8083 --mcp-port 8084

# 3. 终端 2：启动 Java 21 DDD 控制平面（注意多模块变更后先 install 本地仓）
cd java && mvn -DskipTests install && SERVER_PORT=18080 MATEONE_DEPLOYMENT_MODE=backend mvn -pl mateone-interfaces spring-boot:run

# 4. 终端 3：启动 React 19 工作台 (:5173 自动反代 /api 至后端)
VITE_API_TARGET=http://127.0.0.1:18080 npm --prefix apps/web run dev -- --host 127.0.0.1 --port 5173
```

### 2. 全栈 Docker Compose 一键启动（PostgreSQL + Rust + Java + Web）

```bash
docker compose up --build -d
# 访问 Web 工作台: http://127.0.0.1:3000 | Java 控制面: :8080 | Rust 引擎: :4900-4903
```

### 3. 云端 SaaS 控制面独立部署（配合桌面端 Hybrid 模式）

```bash
docker compose -f docker-compose.backend.yml up --build -d
# 如需在云端附带托管 Rust 执行节点：
docker compose -f docker-compose.backend.yml --profile cloud-rust up --build -d
```

---

## 文档体系地图（`docs/` 与 `.harness/`）

| 文档 | 目标读者 | 核心内容 |
| --- | --- | --- |
| [**文档中心总览**](docs/README.md) | 全部读者 | 按视角组织的完整产品、技术与运维导航中心 |
| [**L5 人类共生智能文明白皮书**](docs/VISION_L5.md) | 决策者、架构师、超级个体 | 从 L1 到 L5 文明跃迁的模型、五大公理与核心赋能价值 |
| [**全景功能复盘报告**](docs/RETROSPECTIVE.md) | 研发、贡献者、评估者 | 百轮演进与核心跃迁期复盘：工程盘点、实测指标与方法论沉淀 |
| [**全功能用户使用手册**](docs/USER_GUIDE.md) | 终端用户、团队协作者 | `/chat`、Arena PK、`/`、`@`、`/connect`、模型中心、Orca、工作流与全模块实操 |
| [**12 大 CLI 与 Bridge 协议指南**](docs/CLI_AND_BRIDGE.md) | 极客开发者、本地模型用户 | 12 大 CLI 协议矩阵、ACP 热池、深度鉴权探测与本地 Bridge 零门槛路由 |
| [**部署、桌面端与工程护栏运维**](docs/DEPLOYMENT.md) | 运维工程师、SaaS 运营商 | 本地开发、Tauri 桌面打包、Docker 混合部署、环境密钥规范与 `.harness` 门禁 |
| [**双平面系统架构规范**](ARCHITECTURE.md) | 架构师 | 控执分离边界与依赖倒置检查 |
| [**API 与 CLI 接口参考**](docs/API.md) | 集成开发者 | `mateone` CLI 命令矩阵与 REST/SSE 全量路由 |
| [**Phase VI 企业级升级总览**](docs/UPGRADES.md) | 架构师 | 智能路由熔断、语义缓存、沙箱与审计链、DAG 与图谱记忆详情 |
| [**能力对齐矩阵**](FEATURE_PARITY_MATRIX.md) | 评估者 | 分模块 Rust / Java / Web 能力清单 |
| [**`.harness` 工程宪法**](.harness/README.md) | 贡献者与 AI 代理 | 自动化检查命令（`make harness` / `make harness-bench` / `make harness-full`） |

## 开源协议

Apache-2.0 — 详见 [LICENSE](LICENSE)。
