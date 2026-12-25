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
- **ACP 自动注入本机 MCP 网关（`:8084/mcp`）**：握手声明 `mcpCapabilities.http` 的 ACP CLI（如 Kimi Code CLI）新建或恢复会话时，自动接入本机 17 个零配置 MCP 工具（含 `memory_search`、`memory_save`、`project_list`、`project_read_spec` 等）。配置了 `MATEONE_LOCAL_TOKEN` 时仅对回环地址附带 Bearer 令牌；若对端不支持，会自动回退并保留原会话历史。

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

| 提示 | 原因 | 处理 |
| --- | --- | --- |
| `[CLI_LOGIN_REQUIRED]` | 原生登录凭证缺失或过期 | 终端执行卡片给出的登录命令，或点「改用 Bridge 代理模式」（自动保留上下文并重试）。手动入口：输入框「对话模式与偏好 -> 本机 CLI 权限与凭据 -> 高级凭据」。 |
| `[CLI_RATE_LIMITED]` | 上游 `429` 限流或额度不够 | 稍后重试，或点「换模型重试」。 |
| `[CLI_MODEL_UNAVAILABLE]` | 模型 ID 不可用或无权限 | 换模型重试，或改用 Bridge 代理模式。 |
| `[CLI_UPSTREAM_UNREACHABLE]` | 超时、`502/503/504` 或本地端口没开 | 检查网络、Magpie（`3425`）、Ollama（`11434`），确保代理不劫持 `127.0.0.1`。 |
| `[CLI_TOOL_LOOP_DETECTED]` | 连续 4 次以上发起不同 ID 的相同工具调用且无输出 | 缩小任务范围后重试，或切回纯对话 / 标准权限。 |
| `[CLI_TURN_STALLED]` | 超过 120s 无 stdout 输出，已自动停掉 | 重试，或换其他已就绪 CLI / Magpie 模型。 |
| 返回空内容 | 回环流量被代理截获，或本地服务未启动 | 绕过 `127.0.0.1` / `localhost` 代理，确认 Ollama 或 Magpie 在跑。 |
| 扫描不到已装的 CLI | 在自定义目录，或跨架构 shim 损坏 | 用 `command -v <命令>` 查完整路径填入「自定义二进制路径」；shim 损坏则重装。 |
| 想看工具调用详情 | 核对命令、参数或耗时 | 点开消息下方折叠卡，或看右侧 Monitor。 |

---

## 六、已知坑与稳定性处理

实测 `kimi-code`（v2.4.1）、`codex`、`opencode` 后修掉的 5 个问题：

1. **纯对话扫仓库、乱写盘**
   - **问题**：没绑目录时问 PRD/PPT/Excel，CLI 仍会跑 `explore` 扫当前仓库或往磁盘写 `.html`，拖到 134s+。
   - **做法**：`cwd` 为空或 `.` 时统一切到空目录 `~/.mateone/pure-chat-sandbox`，跳过 Git 快照，并要求代码/HTML 直接贴在代码块里（`taiyi --no-cwd` 不受影响）。
2. **`kimi-code` 写大文件被误杀**
   - **问题**：长 `Write` 会发同一 `toolCallId` 的多帧 `tool_call_update`，旧版循环检测没按 ID 去重，第 4 帧就发 `session/cancel` 中断了。
   - **做法**：`turn_guard.rs` 按 `seen_tool_call_ids` 去重，`acp_client/protocol.rs` 过滤重复帧。实测写 15.5 KB `dashboard.html` 不再中断。
3. **ACP 热进程坏死、提示词丢失、报错丢细节**
   - **做法**：新 ACP 会话前置 `req.system_prompt`（覆盖全部 15 款 ACP CLI）；热进程非认证失败时销毁并重拉一次；RPC 报错保留 `error.data` 里的状态码。
4. **Bridge 误选本地 9B 模型、标签显示不实**
   - **问题**：Magpie 和 Ollama（`qwen3.5:9b`）同时在线时，`:8081` 误走了 `qwen3.5:9b`，PRD 150s、HTML 原型卡到 193s，底部还写着 `Kimi K2.5`。
   - **做法**：`select_local_chat_model` 改为精确 ID → Magpie 均衡模型（如 `codex/gpt-6.2-sol`）→ 本地模型；Bridge 模式上报真实 `resolved_model`。改完 PRD 降至 `24–30s`，HTML 原型降至 `38–87s`。
5. **工具卡露 JSON、重复行、重试丢上下文**
   - **做法**：工具卡只取任务名/描述字段，不拼裸 `{...}`；状态行不再重复 3 遍；重试和一键切 Bridge 保留当前应用/伙伴胶囊；计划条去掉 `**` 裸符号并仅跟最新回复；去掉重复的跳转胶囊。
6. **纯对话文档被包进外层 ```` ```markdown ```` 围栏**
   - **做法**：在 `PURE_CHAT_SYSTEM_DIRECTIVE` 和非代码应用提示词里区分常规文档与代码/HTML 原型，正文、大纲、报告、SOP 直接按常规 Markdown 输出；前端 `unwrapWholeMarkdownDocumentFence` 对整篇被围栏包裹且含标题/表格/列表的回复做兜底解包。
7. **`kimi-code` 连续读多文件触发 `Read` 空参假熔断**
   - **问题**：Kimi ACP 初始 `tool_call` 帧的 `rawInput` 为空 `{}`，读 4 个项目规范文件时各自带不同 `tool_call_id`，被误判为连续 4 次相同空参调用并中止。
   - **做法**：`turn_guard.rs` 跳过 `tool_call_id` 非空但 `input_preview` 为空的占位帧，等真实参数到达后再按 `(tool_name, input_preview)` 判重。
8. **隔离副本发消息回跳主项目、合并提交 Diff 为空**
   - **做法**：`WorkspaceIdeView.tsx` 仅在真正切换会话时同步 `session.workingDir`（不再因后台刷新或回合结束覆盖当前隔离副本目录）；`project_engine.rs` 的 `inspect_version_diff` 补充 `-m --first-parent`，确保合入隔离副本产生的 `--no-ff` 合并提交也能返回完整文件清单与补丁。
9. **已删隔离副本触发 `500` 及 `ui-prototype` 抢写 HTML**
   - **做法**：`file_browser.rs` 对缺失的工作区根目录改返 `404` 而非 `500`，前端 `resolveLiveWorkspaceRoot` 自动将已删除的 `.mateone-worktrees/*` 回退到父项目主目录（父目录也不存在时才退回纯对话）。同时收敛 `ui-prototype` 触发条件，只有用户明确要求原型或可预览页面时才输出单文件 HTML，第一轮 PRD、大纲和复盘保持常规 Markdown。

### 待优化
- `kimi acp` 写大文件时逐字符推 `rawInput`，会产生上千条 `tool_call` SSE（目前不中断，后续可做节流压到 ~10 条）。
- Excel / PPT 应用目前主要出公式和 HTML 原型，后续可按需接本地脚本直接读写 `.xlsx` / `.pptx`。
- 对原生上游长时间无响应的 CLI（如未配好端点的 `opencode`），后续在选择器里补充提示。
