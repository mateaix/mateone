# MateOne 全景功能复盘报告（Retrospective）

本复盘基于 MateOne 代码仓库当前最新主线状态，客观盘点从 **R001–R100 百轮演进** 到 **体验/流式/SaaS/全 CLI 协议跃迁** 阶段已完整落地的全部子系统、关键技术突破、实测数据与工程沉淀。

---

## 一、工程体量总览（代码事实盘点）

| 架构平面 | 技术栈与资产规模 | 关键位置 |
| --- | --- | --- |
| **Rust 执行平面** | **13 个 Workspace Crates**：`agent-runtime`、`llm-bridge`、`relay`、`mcp-gateway`、`cli`、`core`、`collections`、`ffi`、`macos`、`windows`、`linux`、`mobile`、`wasm` | `rust/crates/` |
| **Java 21 控制平面** | **4 层严格 DDD 模块**（`domain` -> `application` -> `infrastructure` -> `interfaces`），**29 个 REST/SSE 控制器**，**Flyway `V1`–`V5` 迁移脚本** | `java/` |
| **多端交互层** | **React 19 + Vite 8 + Tailwind CSS 4 + TypeScript**（**15 个核心页面路由**与功能模块） + **Tauri v2 桌面壳** | `apps/web/src/features/`、`apps/desktop/` |
| **模型与 CLI 生态** | **70 家供应商 / 1,971 个内置模型** + 本地 `Ollama` / `Magpie` / `LM Studio` 探测 + **12 大海内外本地 CLI**（含 6 个 ACP 常驻热池引擎） | `rust/crates/llm-bridge/`、`rust/crates/agent-runtime/` |
| **扩展与通讯生态** | **7 大 IM 通讯平台** + **12 个插件 / 10 个系统技能 / 8 个 MCP 模板** + Ghost Cards | `opensource_marketplace.json`、`ImController.java` |
| **工程治理护栏** | **`.harness/` 8 项自动化门禁** + CI/CD + 多阶段容器编排（`docker-compose.yml` & `docker-compose.backend.yml`） | `.harness/verify.py` |

---

## 二、十大核心子系统落地复盘

### 1. 核心会话工作台（`/chat` & `/inbox`）
- **ChatGPT × 极简纸感融合视觉规范**：建立统一设计规范（`docs/UI_DESIGN_SPEC.md`），全面支持 MateOne Light、Dark、Midnight OLED 与 High-Contrast Dark，零原生 `<select>`（统一使用 `UiSelect` Portal 组件），顶部和底部工具栏克制对齐。
- **60fps 零闪烁流式渲染引擎**：通过 `requestAnimationFrame` 批量刷写增量分片，结合 `streamingMarkdown.ts` 自动修复未闭合代码块与数学公式；支持 **GitHub Flavored 表格（含 TSV 复制）**、`Highlight.js` 代码高亮、`KaTeX`（含裸公式如 `\boxed{...}` 自动归一化）、`Mermaid` 流程图、可折叠 `<think>` 思考过程卡片与可折叠 `<quote>` 引用卡片。
- **完整生产力交互闭环**：
  - 支持用户消息先于后端立即上屏，出错后仍完整保留历史支持重试；
  - 支持原地重新生成（`DELETE /api/v1/sessions/{id}/messages?fromSeq=` + `skipUserAppend`）；
  - 输入框全面支持 **11 个内置 `/` 斜杠命令**（`/new`、`/connect`、`/files`、`/diff`、`/terminal`、`/review`、`/handoff`、`/clear`、`/plan`、`/explain`、`/test`）与 **`@` 上下文检索**（`@file`、`@git-diff`、`@bot`、`@memory`，`@` 选中后自动清理残留片段，`Esc` 一键关闭面板）；
  - 右侧按需展开 **IDE 抽屉**（本地文件树、Git Diff 比对、沙箱受控终端）与多智能体 PK 状态监控。

### 2. 对话式引导接入引擎（`/connect` Concierge）
- 打破“堆叠几十个设置表单”的传统后台思维，用户在任意对话中输入 `/connect` 即可用自然语言引导系统完成：IM 机器人绑定、云端供应商 API Key 接入、远程 Java 后端切换、或扫描本机 CLI/本地推理引擎。

### 3. 全模型中心与智能路由（`/models`）
- **70 家供应商 / 1,971 个模型目录**：Rust 与 Java 双端目录文件字节级完全同步（由 `.harness` 强校验），配备完整 SVG 品牌标识与双向检索浏览。
- **企业级路由与容错（`llm-bridge`）**：
  - **Smart LLM Router**：EWMA 延迟估算（`alpha = 0.25`）与三态熔断器（连续 3 次失败或错误率 `>= 50%` 触发熔断并自动降级回落）；
  - **三元组语义缓存**：正则规范化 + 三字符组 Jaccard 相似度（阈值 `>= 0.92`）+ bounded LRU 缓存；
  - **多订阅凭据池 & 混用切换**：支持订阅额度轮询/故障切换、云端 SaaS 托管信用点计费（Flyway `V5`）、以及本机 Ollama/Magpie/LM Studio 一键切换（针对本地模型优化如关闭冗长推理开销以显著降低首字延迟 TTFT）。

### 4. 12 大本地 CLI 统一协议栈与 Rust Bridge 多协议代理（近期重大突破）
- **通用 ACP v1 stdio 引擎（`acp_client.rs`）**：将早期仅服务 Kimi CLI 的流式客户端抽象升级为统一引擎，覆盖 **`kimi-code`、`opencode`、`gemini-cli`、`qoder`、`qwen-code`、`iflow`** 共 6 大 CLI，提供：
  - **180 秒常驻热进程池（每 Key 最多 2 个并发池化子进程）**：消除冷启动开销；
  - **实时过程可视化**：流式输出 `agent_thought_chunk`、`agent_message_chunk`、实时 `tool_call` / `tool_call_update` 去重聚合卡片与计划推进；
  - **模式动态协商**：兼容 `session/set_config_option` 与 `session/set_mode`（如 `default`、`plan`、`acceptEdits`、`bypassPermissions`）。
- **Codex & 其它流式 CLI**：`codex` 通过持久 JSON-RPC 协议（`codex_app_server.rs`）双向协同并支持自定义 `binary_path` 与统一鉴权错误分类；`claude-code`、`cursor-agent`、`codebuddy`、`trae`、`pi` 统一接入结构化 JSON 流式解析器与 `thinking`/工具事件提取。
- **深度鉴权探测与空输出防护**：针对各家 CLI 的本地 OAuth/Token 配置文件进行真实深度探测（解决以往“目录非空即误判已登录”导致超时 24 秒才报错的问题），并在无任何文本/报错吐出时拦截并给出清晰诊断建议。
- **Rust `llm-bridge` 三协议实时翻译**：同时暴露 OpenAI（`/v1/chat/completions` & `/v1/responses`）、Anthropic（`/v1/messages`）与 Google Gemini（`/v1beta/models/{*rest}`，`normalize_gemini_schema_types` + 无多余 `event:` 帧以精确兼容 `@google/genai` SSE 正则）端点——让本机未登录官方账号的 CLI 通过 **Rust Bridge** 直连本地 Ollama / Magpie 或后端池顺利运行。

### 5. 多模对抗 Arena PK & Orca 并行智能体团队（`/chat` PK & `/orca`）
- 支持双路并发流式响应、独立骨架 shimmer 加载动画与单侧报错隔离；
- Orca 支持角色预设、团队拓扑保存、异步注意力汇报与 Git Worktree 分离执行。

### 6. 可视化 Workflow DAG（`/workflows`）
- 后端 `DagValidator` 执行 Kahn 拓扑环路校验并拆解并行波次（Wave Execution）；支持关键步骤挂起为 `WAITING_APPROVAL`，等待人类审阅通过后再续跑；前端提供交互式 SVG DAG 编辑器与运行态可视化。

### 7. 混合图谱 + 向量 + 时间衰减记忆 & 目标/自动化闭环（`/memory`、`/goals`、`/scheduler`）
- **记忆（`/memory`）**：支持跨会话自动知识蒸馏（`/api/v1/memory/distill`）建立 `FOLLOWS` 节点关联，融合 64 维向量检索、FTS 与时间衰减；
- **目标（`/goals`）**：长周期多阶段目标拆解与到期评估调度；
- **自动化（`/scheduler`）**：支持间隔、Cron 与外部 `POST /api/v1/webhooks/{token}` 实时触发，接入统一运行器与实时状态更新。

### 8. GitHub/GitLab PR 自动跟进 & 7 平台 IM 枢纽（`/prs`、`/im`）
- PR 跟踪面板自动同步 GitHub/GitLab 状态并由 `PrActionEvaluator` 生成可执行审查动作；
- IM 枢纽覆盖飞书、钉钉、企业微信、微信 iLink、Slack、Telegram 与 Discord 7 大渠道，消息与凭据全程 AES-256-GCM 加密持久化。

### 9. 跨端联动与开放插件市场（`/devices`、`/skills`、`/plugins`）
- **Device Link & SSH Relay（`mateone-relay`）**：支持设备配对心跳、AgentNet 隧道与 SSH 远程代理网关；
- **MCP 网关与开源市场（`mateone-mcp-gateway`）**：实现 JSON-RPC 2.0 `/mcp`、Ghost v3 卡片切换板、CSP 安全校验以及 12 插件 / 10 技能 / 8 MCP 模板一键装配。

### 10. 双平面 SaaS 运营与零信任安全治理（`/admin` & `.harness/`）
- **多租户与 SaaS 商业闭环**：支持租户管理、5 角色 RBAC、作用域受限 `mo_live_*` API Key、令牌桶限流（`X-RateLimit-Remaining`）、SaaS 信用额度钱包（Flyway `V5`）、以及基于 Java `CorsConfig` + `JwtAuthFilter` 的前后端分离部署（支持 `admin` / 多账号与 JWT 失效自动恢复）。
- **不可篡改审计与工程门禁**：SHA-256 哈希审计链（`/api/v1/audit/verify`）、全链路 W3C `traceparent`、Prometheus `/metrics`，配合 `.harness/verify.py` 在每次提交前自动拦截架构违例与体验退化。

---

## 三、关键实测指标（直接来自本机实测输出）

在主线最新提交 `70a042b` 上的真实验证记录：

| 验证维度 | 测试对象与场景 | 实测结果 |
| --- | --- | --- |
| **Rust 单元测试** | `mateone-agent-runtime` + `mateone-llm-bridge` | 全部通过（`33 + 1` 与 `13 + 3`，0 编译器警告） |
| **实时 SSE 协议验证** | `gemini-cli`（Bridge 模式，Rust 翻译 -> Ollama） | Turn 1（冷启 `gemini --acp`）`24.74s` 输出 `GEMINI_BRIDGE_OK`；**Turn 2 热进程池 `+0.11s` 命中 `pid=45500`，`4.48s` 完成**，0 错误 |
| **实时 SSE 未鉴权拦截** | `gemini-cli`（Native 模式，未登录） | 深度探测 + 错误归类 **`1.52s`** 快速返回 `[CLI_LOGIN_REQUIRED]`（从早期阻塞 `24.8s` 降至 `1.52s`） |
| **实时 SSE 热池加速** | `opencode`（Bridge 模式，ACP + `OPENCODE_CONFIG_CONTENT`） | Turn 1 `8.03s`（`pid=47163`）；**Turn 2 热进程池 `+0.04s` 命中复用，总耗时仅 `0.57s`** |
| **多 CLI 全量回归** | `codex`（Native `app-server`） & `kimi-code`（Bridge `acp`） | `codex` `9.06s` 输出 `CODEX_NATIVE_OK`；`kimi-code` `25.60s` 输出 `KIMI_BRIDGE_OK`，均 0 错误 |
| **Chromium 端到端 E2E** | `1280×800` 真实网页连续验证 4 个 CLI + 前期 10 项专项回归 | `Gemini CLI`、`OpenCode`、`Kimi Code`、`Codex` 全部流式正常完成，0 异常报错，0 HTTP `>= 400` |
| **静态工程门禁** | `python3 .harness/verify.py --static` | **8/8 全部通过**（架构隔离、0 原生 `<select>`、目录同步、Clean-room 纯净性等） |

---

## 四、关键工程经验沉淀

1. **客户端 SSE 解析器容错差异极大**：如 `@google/genai` 内部正则要求纯 `data: {...}\n\n` 而拒绝前置 `event: message\n`，通过最小化真实抓包定位并编写精确单测即可一次性根治。
2. **多模块 Maven 热重启必须先 `install`**：当变更涉及 `mateone-domain` / `mateone-application` / `mateone-infrastructure` 时，必须先在 `java/` 根目录执行 `mvn -DskipTests install` 再启动 `mateone-interfaces`，避免读取本地 `.m2` 旧 JAR 引起 `NoSuchMethodError`。
3. **热进程池 + 环境变量清理是本地 CLI 体验分水岭**：通过 `env_clear().envs(...)` 精准注入代理与 Bridge 配置，同时保留回环 `NO_PROXY`，配合 180 秒进程池，能够同时解决“企业代理污染本地请求”和“冷启动动辄 5–10 秒”两大顽疾。
4. **把规范写进 `.harness/verify.py` 而非只写在口头上**：8 项机器检查确保多轮高强度演进不会出现组件风格回退、目录失步或脏字符遗留。
