# MateOne 12 大本地 CLI 引擎与 Rust Bridge 多协议接入指南

MateOne 最显著的工程护城河之一，是将碎片化的海内外编程 CLI 生态与多模型 API 协议**完全统一在同一套高性能 Rust 运行时（`mateone-agent-runtime` + `mateone-llm-bridge`）之下**。

---

## 一、12 大本地 CLI 引擎全景协议矩阵

下表对应接口 `GET /v1/harnesses/local-cli`（实现见 `rust/crates/agent-runtime/src/cli_adapter.rs` 与 `acp_client.rs`）：

| `kind` 标识 | 名称 | 地域 | 可执行命令 | 协议模式 | 热进程池 | 深度登录探测与引导命令 | Bridge 支持 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `kimi-code` | **Kimi Code CLI** | 国内 · 月之暗面 | `kimi` | `acp-stdio` | 180s（最多 2 并发） | 解析真实凭据；`kimi login` | 支持 |
| `qoder` | **Qoder CLI** | 国内 · 阿里 | `qodercli` | `acp-stdio / stream-json` | 180s | 深度探测 `~/.qoder*` 凭证；`qodercli login` | 支持 |
| `qwen-code` | **Qwen Code CLI** | 国内 · 通义 | `qwen` | `acp-stdio / stream-json` | 180s | 深度探测 `~/.qwen` OAuth / Key；`qwen` | 支持 |
| `codebuddy` | **CodeBuddy CLI** | 国内 · 腾讯 | `codebuddy` | `stream-json` | — | Token/Env 深度校验；`codebuddy` | 支持 |
| `iflow` | **iFlow CLI** | 国内 · 心流 | `iflow` | `acp-stdio` | 180s | Token/Env 深度校验；`iflow` | 支持 |
| `trae` | **Trae Agent CLI** | 国内 · 字节 | `trae` | `stream-json` | — | Token/Env 深度校验；`trae` | 支持 |
| `claude-code` | **Claude Code CLI** | 海外 · Anthropic | `claude` | `stream-json` | — | 原生凭证 + 实时 `tool_use` 块；`claude login` | 支持 |
| `codex` | **Codex CLI** | 海外 · OpenAI | `codex` | `app-server-jsonrpc` | 持久 App-Server | `~/.codex/auth.json`；`codex login` | 支持 |
| `gemini-cli` | **Gemini CLI** | 海外 · Google | `gemini` | `acp-stdio` | 180s（最多 2 并发） | 深度检验 `~/.gemini` 凭证 / API Key；`gemini` | 支持 |
| `cursor-agent` | **Cursor Agent CLI** | 海外 · Cursor | `cursor-agent` | `stream-json` | — | 深度校验 Token（非空目录即放行）；`cursor-agent login` | 支持 |
| `opencode` | **OpenCode / ACP** | 海外 · 开源 | `opencode` | `acp-stdio` | 180s（最多 2 并发） | `~/.local/share/opencode/auth.json`；`opencode auth login` | 支持 |
| `pi` | **Pi Coding Agent** | 海外 · Pi Agent | `pi` | `pi-json` | — | Token/Env 深度校验 + `thinking_delta` | 支持 |

---

## 二、ACP v1 统一引擎与 180 秒热进程池（`acp_client.rs`）

对于 `kimi-code`、`opencode`、`gemini-cli`、`qoder`、`qwen-code`、`iflow` 这 6 个支持 ACP（Agent Client Protocol）的 CLI，MateOne 不采用“每次问答冷启动一次进程”的低效做法，而是实现了一套通用工业级常驻管理层：

1. **冷启仅发生一次**：首次会话通过 `env_clear().envs(child_env)` 安全隔离启动 `acp` 子进程，完成 `initialize` 与 `session/new` 握手；
2. **智能热复用**：同一 `(harness, cwd, binary, credential_mode, base_url)` 的后续连续对话直接从 `AcpProcessPool` 取出已预热的子进程（180s 空闲 TTL，单 Key 最多保留 2 个进程），实测二次唤醒仅需 **40ms–110ms**（例如 `opencode` 第二轮总端到端完成耗时仅 **`0.57s`**）；
3. **实时双向流式协议翻译**：
   - 将 `session/update` 实时翻译为 MateOne SSE 事件：`thinking`（思考过程）、`tool_call`（基于 `tool_call_id` 幂等更新状态与参数）、`plan` 与 `delta`；
   - 智能权限协商：根据当前前端选择的权限模式（`default` / `plan` / `acceptEdits` / `bypassPermissions`），自动映射到 Kimi 的 `session/set_config_option`（`auto`/`plan`/`yolo`）或 Gemini 的 `session/set_mode`（`autoEdit`/`plan`/`yolo`）及 `request_permission` 自动应答策略；
   - **安全降级兜底**：仅当 ACP 进程在 `spawn` 或 `initialize` 阶段不可用时，才平滑回退到 `-p` 批处理模式；一旦握手成功且中途遇到 `-32000` 等鉴权报错，直接给出明确 `[CLI_LOGIN_REQUIRED]` 指引，不再盲目重跑耗时 20+ 秒的重复试探。

---

## 三、Native Auth vs. Rust Bridge：如何实现“无官网账号照样用全部 CLI”？

在 Composer 底部选中任意 CLI 引擎时，可通过 **凭证模式胶囊** 在两者之间随时切换：

### 1. Native Auth（原生认证模式）
- **机制**：使用你本机原本就登录好的官方 CLI 凭据（如本机已执行 `codex login`、或 `~/.local/share/opencode/auth.json`）。
- **深度预检**：如果你尚未登录某个 CLI（如本地 `gemini-cli` 或 `kimi-code` 未登录），`cli_adapter.rs` 会做深度校验并在前端与 SSE 中快速（如 `1.52s`）返回标准化 `[CLI_LOGIN_REQUIRED]` 错误及一键可复制的登录命令——**并主动提示“切回 Bridge 代理转发”**。

### 2. Rust Bridge（本地多协议代理转发模式 · 特色能力）
- **机制**：由 `mateone-llm-bridge`（默认开发端口 `:8081`，容器端口 `:4900`）充当本地透明多协议网关：
  - 当 CLI 向不同官方协议端点发请求时，`llm-bridge` 在本地即时做**双向协议翻译**并转发给你配置好的本地推理引擎（如本机 `Ollama :11434` 的 `gemma4:latest` / `deepseek-r1:7b`、`Magpie :3425`、`LM Studio :1234`）或平台配置好的云端模型：
    - **OpenAI 兼容 CLI**（如 `opencode` 自动注入 `OPENCODE_CONFIG_CONTENT`、`qoder`、`qwen-code`、`iflow`、`codebuddy`、`trae`、`pi`）：直连 `/v1/chat/completions` 与 `/v1/responses`；
    - **Anthropic 协议 CLI**（如 `claude-code`、`kimi-code`）：直连 `/v1/messages`，自动级联翻译并兼容本地 Ollama 回退；
    - **Google GenAI 协议 CLI**（如 `gemini-cli`）：MateOne 自动注入 `GOOGLE_GEMINI_BASE_URL` 与兜底 `GEMINI_API_KEY`，`llm-bridge` 的 `/v1beta/models/{*rest}` 处理 `:generateContent` 与 `:streamGenerateContent`，自动递归将 Gemini 的大写 Schema 类型（`STRING`/`OBJECT` 等）归一化为标准 JSON Schema 小写，并输出严格匹配 `@google/genai` 正则的纯 `data: {...}\n\n` SSE 帧。

---

## 四、常见问题排查

| 现象 | 原因说明 | 解决方式 |
| --- | --- | --- |
| 报错 `[CLI_LOGIN_REQUIRED]` | 所选 CLI 处于 `Native Auth` 模式且本机无有效登录凭证 | 1) 在终端运行提示中的登录命令（如 `kimi login`、`gemini`、`opencode auth login`）；或 2) 在输入框下方直接将凭证切换为 **`Rust Bridge`** |
| 报错 `(CLI completed without text output)` | 本地子进程提前退出或未产生有效输出（如代理冲突、权限拦截或模型返回空帧） | 检查系统代理变量是否污染环回地址（MateOne 默认保留 `NO_PROXY=127.0.0.1,localhost`），或确认本机 Ollama 服务是否正在运行（`http://127.0.0.1:11434`） |
| `/v1/harnesses/local-cli` 显示某个 CLI `available: false` | 二进制文件未安装在标准路径或当前 `PATH` 中 | 使用卡片给出的 `installHint` 安装（如 `npm i -g @google/gemini-cli`），或在后端请求中显式指定 `binaryPath` |
| 想了解某次 CLI 请求的完整过程 | 需要排查工具参数、耗时或模型响应细节 | 使用 `POST /v1/cli/turns/stream` 实时观察 SSE 中的 `start`、`thinking`、`tool_call`、`delta` 与 `done` 事件，或导出 `/api/v1/sessions` trace |
