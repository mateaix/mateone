# 本机编程 CLI 与本地桥接使用说明

如果你电脑上同时装了 Claude Code、Codex CLI、Kimi Code、Gemini CLI、Aider、Goose、Kiro 等工具，过去每换一个工具都要重新配环境、查登录状态、看输出日志。

MateOne 帮你把本机已经装好的 **30 个编程 CLI**（其中 **16 款支持 ACP 暖连接**）统一收到一个面板里，沿用你原本的目录权限和工作习惯；就算手头没有某家的官方订阅，也能直接借你本机的 Ollama、LM Studio、Magpie 或自己的 API Key 把它跑起来，并且原生支持图片多模态直传与四协议实时转换。

---

## 一、支持哪些本机编程 CLI（共 30 个，16 款支持 ACP 暖连接）

打开「设置 → 模型供应商 → 本机 CLI 对端」，点击「重新扫描本机 CLI」即可自动识别下面这些已安装工具。面板提供 **仅 ACP** 筛选胶囊、关键字搜索与一键清空、**自动探测本机配置模型标签**（如 `模型: kimi-code/k3`）、**单个快速测试**与**批量测试**（以 `plan` 只读模式顺序探测就绪 CLI）。

### 国内生态（9 款）

| 标识 (`kind`) | 工具名称 | 常用终端命令 | 通信协议 | 登录/配置自检方式 | 本地桥接 |
| --- | --- | --- | --- | --- | --- |
| `kimi-code` | **Kimi Code CLI** | `kimi` | `acp-stdio` | `kimi login` 与 `~/.kimi-code/config.toml` | 支持 |
| `deepseek-harness` | **DeepSeek Harness (dsh)** | `dsh` | `acp-stdio / headless` | `DEEPSEEK_API_KEY` 与 `~/.deepseek/` | 支持 |
| `qoder` | **Qoder CLI** | `qodercli` | `acp-stdio / stream-json` | `qodercli login` 与 `~/.qoder*` | 支持 |
| `qwen-code` | **Qwen Code CLI** | `qwen` | `acp-stdio / stream-json` | `~/.qwen` OAuth 或 `DASHSCOPE_API_KEY` | 支持 |
| `codebuddy` | **CodeBuddy CLI** | `codebuddy` | `acp-stdio / stream-json` | `CODEBUDDY_API_KEY` 与 `~/.codebuddy` | 支持 |
| `workbuddy` | **WorkBuddy (腾讯)** | `workbuddy` | `acp-stdio / stream-json` | `WORKBUDDY_API_KEY` 与 `~/.workbuddy` | 支持 |
| `taiyi` | **太一工作 CLI** | `taiyi` | `exec-jsonl / mcp` | `taiyi status --json` 与 `~/.taiyi/desktop.json` | 支持 |
| `iflow` | **iFlow CLI** | `iflow` | `acp-stdio` | `~/.iflow` 凭证与配置 | 支持 |
| `trae` | **Trae CLI** | `trae` | `stdio` | `~/.trae` 凭证与配置 | 支持 |

### 全球生态（21 款）

| 标识 (`kind`) | 工具名称 | 常用终端命令 | 通信协议 | 登录/配置自检方式 | 本地桥接 |
| --- | --- | --- | --- | --- | --- |
| `claude-code` | **Claude Code** | `claude` | `stream-json` | `claude login` 与 `~/.claude/settings*.json` | 支持 |
| `codex` | **Codex CLI** | `codex` | `app-server-jsonrpc` | `codex login` 与 `~/.codex/config.toml` | 支持 |
| `gemini-cli` | **Gemini CLI** | `gemini` | `acp-stdio` | `~/.gemini/settings.json` 或 `GEMINI_API_KEY` | 支持 |
| `cursor-agent` | **Cursor Agent CLI** | `cursor-agent` | `stream-json` | `cursor-agent login` 与 `~/.cursor` | 支持 |
| `opencode` | **OpenCode / ACP** | `opencode` | `acp-stdio` | `~/.local/share/opencode/auth.json` | 支持 |
| `pi` | **Pi Coding Agent** | `pi` | `pi-json` | `~/.pi/agent/auth.json` 或通用 Key | 支持 |
| `aider` | **Aider CLI** | `aider` | `headless-text` | `~/.aider.conf.yml` 与供应商 Key | 支持 |
| `github-copilot` | **GitHub Copilot CLI** | `copilot` | `acp-stdio / programmatic` | `copilot /login` 与 `~/.copilot/config.json` | 支持 |
| `goose` | **Goose CLI (Block)** | `goose` | `acp-stdio / stream-json` | `~/.config/goose/config.yaml` 与 `GOOSE_MODEL` | 支持 |
| `amp` | **Amp CLI (Sourcegraph)** | `amp` | `stream-json` | `amp login` 与 `AMP_API_KEY` | 支持 |
| `droid` | **Factory Droid CLI** | `droid` | `exec-jsonl` | `~/.factory/auth.json` 与 `FACTORY_API_KEY` | 支持 |
| `cline` | **Cline CLI** | `cline` | `headless-json` | `cline auth` 与 `~/.cline/config.json` | 支持 |
| `kiro` | **Kiro CLI (AWS)** | `kiro-cli` | `acp-stdio / headless` | `kiro-cli login` 与 `~/.kiro/settings/cli.json` | 支持 |
| `auggie` | **Augment Code CLI** | `auggie` | `acp-stdio / headless` | `auggie login` 与 `~/.augment/settings.json` | 支持 |
| `kilo` | **Kilo Code CLI** | `kilo` | `acp-stdio / headless` | `kilo auth` 与 `~/.kilo/config.json` | 支持 |
| `crush` | **Charm Crush CLI** | `crush` | `headless-text` | `~/.config/crush/crush.json` 与供应商 Key | 支持 |
| `vibe` | **Mistral Vibe CLI** | `vibe` | `acp-stdio / headless` | `MISTRAL_API_KEY` 与 `~/.vibe/config.toml` | 支持 |
| `openhands` | **OpenHands CLI** | `openhands` | `headless-text` | `LLM_API_KEY` 与 `~/.openhands/config.toml` | 支持 |
| `rovo-dev` | **Rovo Dev CLI (Atlassian)** | `acli` | `acp-stdio / headless` | `acli rovodev auth login` 与 `~/.rovodev/config.yml` | 支持 |
| `roo-code` | **Roo Code CLI** | `roo` | `stream-json` | `roo auth` 与 `~/.roo/config.json` | 支持 |
| `plandex` | **Plandex CLI** | `plandex` | `headless-text` | `~/.plandex/auth.json` 与供应商 Key | 支持 |

> 如果某个工具在你的终端里能用、扫描却没找到，通常是因为它在自定义目录里——用 `command -v <命令>`（Windows 用 `where.exe <命令>`）查出路径后，填进该卡片的「自定义可执行文件路径」重新扫描即可。

---

## 二、性能、自检与运维体验

很多包装器每次发消息都重新冷启动一次进程，光握手就要等两三秒。为了减少冷启动等待和环境报错，MateOne 在 Rust 本机引擎里做了几件具体处理：

- **16 款 ACP 暖连接池 + Codex App Server**：对于 `kimi-code`、`opencode`、`gemini-cli`、`qoder`、`qwen-code`、`codebuddy`、`workbuddy`、`iflow`、`deepseek-harness`、`github-copilot`、`goose`、`kiro`、`auggie`、`kilo`、`vibe`、`rovo-dev` 及 `codex`，第一次提问完成启动与目录握手后，同一目录下追问直接复用会话进程，通常几十毫秒内开始流式输出。
- **闲置自动回收**：同一套参数最多保留 2 个常驻进程，闲置 3 分钟后自动释放；随时可在顶部 **Monitor** 手动清理。
- **损坏 Shim 自动过滤**：扫描版本输出时自动识别跨架构缺失二进制等损坏 shim（如部分平台下残留的全局 npm wrapper），避免把不可用命令误标为已就绪。
- **原生系统指令路由与 `taiyi --no-cwd`**：支持原生系统指令参数直传的 CLI（避免在用户提示词前拼接包裹标签污染上下文）会自动走对应原生通道；无工作目录会话调用太一工作 CLI 时自动附加 `--no-cwd`。
- **多格式自动模型探测**：自动读取 TOML（`codex`、`kimi-code`、`vibe`、`openhands`）、JSON（`claude-code`、`gemini-cli`、`opencode` 等）与 YAML（`aider`、`goose`、`rovo-dev`）配置文件，直接在卡片头部展示当前默认模型标签。
- **单个快速测试与批量测试**：可点击任意已就绪 CLI 的「测试」验证端到端连通性与耗时，或在顶部一键「批量测试」按 `plan` 只读模式顺序检活并显示 `通过/总数`。
- **只读安装识别与自动更新检查**：区分 `homebrew`、`npm`、`volta`、`mise`、`app-bundle`、`standalone` 等安装来源；只读目录给出清晰升级命令，可写目录支持一键更新。

---

## 三、两种凭证怎么选：「原生 CLI 登录」vs.「本地桥接」

在输入框底部选好一个 CLI 后，可以在凭证开关里随时切换这两种模式：

### 1. 原生 CLI 认证（默认推荐给已有官网账号的人）
- **适合谁**：你已经在终端登录了对应官方账号（如 Claude Pro/Max、ChatGPT Plus/Pro、Google/Kimi 账号）。
- **怎么工作**：MateOne 直接沿用你电脑上原有的登录状态、额度池和工具能力，不需要再复制一份密钥贴进工作台。

### 2. 本地桥接转发（不用官网账号也能用全部 CLI）
- **适合谁**：你想拿 **本机 Ollama / LM Studio / Magpie**，或你在 MateOne 里配好的其他模型 Key，去驱动任意一个 CLI 的代码编辑和工具能力。
- **怎么工作**：由运行在本机 `:8081` 的 Rust `llm-bridge` 充当中转站，在背后实时接管并转换请求——无论是 OpenAI Chat、OpenAI Responses、Anthropic Messages 还是 Google Gemini 协议，都会在本机实时转换成目标模型的接口格式。

> 发送代码前记得看一下右下角或凭证栏：选了「本地桥接 + 本地 Ollama」，代码只会留在本机；如果接的是云端 API 或 Magpie 里的云端路由，代码仍会发向对应的外部服务。

---

## 四、原生多模态图片直传与四协议桥接转换

粘贴或拖拽图片后，MateOne 不会把整段 Base64 塞进文本提示词，而是按目标通道选最合适的方式把图片直接传过去：

- **Rust `llm-bridge` 四协议图片互转**：
  - OpenAI Chat (`image_url`) ⇄ OpenAI Responses (`input_image`)
  - Anthropic Messages (`image` base64 source) ⇄ OpenAI Responses / Chat
  - Gemini (`inlineData`) 实时互通
- **本机 CLI 原生图片直传**：
  - `codex` App Server 使用原生 `localImage` 块；headless `codex exec` 自动附加 `-i <path>`（且放在 `--sandbox` 与 prompt 之前避免参数吞噬）。
  - `opencode` 自动附加 `-f <path>`，并在桥接模式下通过 `OPENCODE_CONFIG_CONTENT` 注入 `attachment: true` 与 `modalities.input: ["text", "image"]`。
  - `aider` 自动附加 `--read <path>`。
  - 支持 ACP 图片能力的对端在握手声明 `promptCapabilities.image` 时直接传递结构化图片块。
- **输出降噪与兼容解析**：内置 Aider 启动横幅/统计行过滤、Cline headless JSON（`type: "say"`）解析、Goose `message.content[]` 工具请求/响应解析，并统一映射各 CLI 错误事件。

---

## 五、常见报错排查

| 你看到的提示 | 常见原因 | 怎么处理 |
| --- | --- | --- |
| 提示 `[CLI_LOGIN_REQUIRED]` | 当前选了「原生登录」，但这台电脑还没登录对应 CLI | 按卡片按钮一键「复制登录命令」去终端登录（如 `codex login`、`kimi login`），或直接点 **「改用 Bridge 代理模式」**（**点击后立即自动重试并保留应用/伙伴上下文**）；也可在输入框「`对话模式与偏好 -> 本机 CLI 权限与凭据 -> 高级凭据`」手动切换 |
| 提示 `[CLI_RATE_LIMITED]` | 触发上游 `429` 限流、过载或额度不足 | 稍后点「重试」，或在错误卡直接选备用模型点「换模型重试」 |
| 提示 `[CLI_MODEL_UNAVAILABLE]` | 请求的模型 ID 当前不可用或账号无权限 | 点「换模型重试」，或本机 CLI 一键点「改用 Bridge 代理模式」自动切到可用网关模型 |
| 提示 `[CLI_UPSTREAM_UNREACHABLE]` | 上游网络超时、`502/503/504` 或本机代理端口未启动 | 检查网络、Magpie（`3425`）或 Ollama（`11434`）是否已启动，关闭全局代理对 `127.0.0.1` / `localhost` 的劫持 |
| 提示 `[CLI_TOOL_LOOP_DETECTED]` | CLI 对**不同调用 ID** 连续发起 4 次以上完全相同的工具调用且无输出进展 | 先核对当前工作目录和提示词范围是否明确，再重试或切回「标准权限 / 纯对话」模式 |
| 提示 `[CLI_TURN_STALLED]` | 超过 120s 无任何 stdout 活动（如某原生上游无响应），已自动安全熔断 | 点「重试」或切换到其他已就绪 CLI / Magpie 模型 |
| 返回空内容 / `(CLI completed without text output)` | 本地代理环境变量抢了回环流量，或桥接目标服务没开 | 确认已关闭对 `127.0.0.1` / `localhost` 的全局代理干扰；若用桥接，检查 Ollama (`11434`) 或 Magpie (`3425`) 是否已启动 |
| 扫描显示未安装，但终端里明明能运行 | 工具装在 nvm / Volta / mise / 自定义目录下，或属于损坏的跨架构 shim | 运行 `command -v <命令>` 把完整路径填入设置页的「自定义二进制路径」；若提示缺少平台二进制则按提示重装该 CLI |
| 想看这一轮 CLI 到底调用了什么工具 | 需要核对执行的命令、参数或耗时 | 点开消息下方的扁平执行摘要卡，或打开右侧「Monitor」面板查看活跃任务与输出细节 |

---

## 六、用户痛点治理与 Kimi Code / ACP 稳定性设计

在围绕 `kimi-code`（`kimi acp` v2.4.1）及 `codex`、`opencode` 的多场景对抗实测中，我们系统性定位并解决了 **5 个直接影响普通用户“能不能把活干完、快不快、稳不稳”的高频痛点**：

1. **纯对话误扫代码仓库与乱写磁盘（导致卡死 134s+）**
   - **现象**：未绑定项目的纯对话里提问 PRD / PPT / Excel 时，CLI 仍能看到启动工作区仓库并自动启动 `explore` 子代理扫代码，或往磁盘写 `.html` 文件。
   - **根因与治理**：在 `rust/crates/agent-runtime/src/cli_adapter/mod.rs` 中将纯对话（`cwd` 为空或 `.`）统一隔离到空沙箱 `~/.mateone/pure-chat-sandbox`，跳过 Git turn 前快照，并注入内联输出约束（默认用 Markdown / 代码块 / 内联 HTML 交付，不落盘，不影响 `taiyi --no-cwd`）。
2. **长 `Write` 流式更新误触发 `ToolLoopDetector` 中途杀进程（`kimi-code` 频繁中断核心根因）**
   - **现象**：生成大文件 HTML（如 18 KB）时，`kimi-code` 在运行约 50s 后突然被 `Tool Loop Guard` 强制中止（提示 `repeated identical tool call 'Write' 4 times without progress`）。
   - **根因与治理**：`kimi acp` 在一次长 `Write` 期间会持续发同一个 `toolCallId` 的多帧 `tool_call_update`；旧版 `ToolLoopDetector` 未按 `tool_call_id` 去重，把第 4 个正常进度分片误判成死循环。现已在 `turn_guard.rs` 按 `seen_tool_call_ids` 去重，并在 `acp_client/protocol.rs` 抑制重复 `tool_call_update`；压测中 15.5 KB `dashboard.html` 写入与校验全程 **0 误熔断**。
3. **ACP 热进程异常未自动重拉起 + 系统提示词未透传 + RPC 丢失 `error.data`**
   - **治理**：在 `acp_client/mod.rs` 中，新会话（非 `session/load` / `session/resume` 续接）强制前置 `req.system_prompt`（惠及全部 15 款 ACP CLI）；热池取出的过期进程在非认证失败时自动销毁并 respawn 重试 1 次；`pool.rs` 与 `acp_client/mod.rs` 均提取 `error.data` 明细以保留真实 `401 / 429 / 502 / ECONNREFUSED` 状态码。
4. **Bridge 模式误选慢速本地 9B 模型且误显原生标签 `Kimi K2.5`**
   - **现象**：当 Magpie（`:3425`）与本地 Ollama（`:11434`，`qwen3.5:9b`）同时在线时，`:8081` Bridge 曾误路由至 `qwen3.5:9b`，导致 PRD 耗时 150s、HTML 原型卡在 193s，且底部仍误标 `Kimi K2.5`。
   - **治理**：`llm-bridge` 的 `select_local_chat_model` 调整为 **精确 ID 匹配 → 优先高速 Magpie 均衡模型（如 `codex/gpt-6.2-sol`）→ 无 Magpie 时回退本地模型**；`agent-runtime` 与前端在 Bridge 模式下真实上报 `resolved_model`，实测 PRD 从 `~150s` 降至 **`24–30s`**、HTML 原型从 `>193s` 降至 **`38–87s`**。
5. **工具执行卡片泄漏原始 JSON 与 3 倍重复行 + 重试丢上下文**
   - **治理**：前后端统一解析 `description / title / task / summary / prompt / subagent_type`，屏蔽裸 `{...}` 拼接与重复标题，展开/折叠/底部状态行各自只显示一次；点击「重试」或「改用 Bridge 代理模式」自动保留上一轮应用/伙伴/技能胶囊；同时清理了计划条的 Markdown 裸 `**` 符号、跨轮残留与重复浮动跳转胶囊。

### 后续可继续打磨项（已记录，防遗忘）
- **长 `Write` 增量 SSE 节流**：压测发现 `kimi acp` 在写 15.5 KB 文件时逐字符更新 `rawInput`，虽不再误熔断，但仍发出约 1,475 条增量 `tool_call` SSE 事件；后续可在 `acp_client/protocol.rs` 对同一 `toolCallId` 的 `rawInput` 更新做首帧收敛或节流（目标压至 ~10 余条），进一步降低前端渲染开销。
- **场景应用原生文件工具直通**：当前 `Excel 表格分析` / `PPT 演示设计` 主要依靠专家规则 + 大模型/CLI 输出公式或可交互 HTML 原型；后续可按需接入本地 Python / MCP 工具直接读写 `.xlsx` 与导出 `.pptx` 文件。
- **非流式/慢原生上游识别**：对部分原生上游长时间无响应的 CLI（如实测中未配置响应端点的 `opencode` 原生路径），保留 `120s` 自动熔断并在选择器侧提供更清晰的就绪提示。
