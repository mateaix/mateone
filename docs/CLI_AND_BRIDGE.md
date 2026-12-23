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
| 提示 `[CLI_LOGIN_REQUIRED]` | 当前选了「原生认证」，但这台电脑还没登录对应 CLI | 按提示在终端运行登录命令（如 `codex login`、`kimi login`），或者把凭证切换成「本地桥接」 |
| 返回空内容 / `(CLI completed without text output)` | 本地代理环境变量抢了回环流量，或桥接目标服务没开 | 确认已关闭对 `127.0.0.1` / `localhost` 的全局代理干扰；若用桥接，检查 Ollama (`11434`) 或 Magpie (`3425`) 是否已启动 |
| 扫描显示未安装，但终端里明明能运行 | 工具装在 nvm / Volta / mise / 自定义目录下，或属于损坏的跨架构 shim | 运行 `command -v <命令>` 把完整路径填入设置页的「自定义二进制路径」；若提示缺少平台二进制则按提示重装该 CLI |
| 想看这一轮 CLI 到底调用了什么工具 | 需要核对执行的命令、参数或耗时 | 点开消息下方的执行折叠卡，或打开右侧「Monitor」面板查看活跃任务与输出细节 |
