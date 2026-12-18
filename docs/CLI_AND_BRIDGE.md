# 本机编程 CLI 与本地桥接使用说明

如果你电脑上同时装了 Claude Code、Codex CLI、Kimi Code、Gemini CLI 等工具，过去每换一个工具都要重新配环境、查登录状态、看输出日志。

MateOne 帮你把本机已经装好的 **15 个编程 CLI** 统一收到一个面板里，沿用你原本的目录权限和工作习惯；就算手头没有某家的官方订阅，也能直接借你本机的 Ollama、Magpie 或自己的 API Key 把它跑起来。

---

## 一、支持哪些本机编程 CLI（共 15 个）

打开「设置 → 模型供应商 → 本机 CLI 对端」，点击「重新扫描本机 CLI」即可自动识别下面这些已安装工具：

| 标识 (`kind`) | 工具名称 | 常用终端命令 | 本机登录自检方式 | 是否支持本地桥接 |
| --- | --- | --- | --- | --- |
| `claude-code` | **Claude Code** | `claude` | 检查本机官方登录状态（`claude login`） | 支持 |
| `codex` | **Codex CLI** | `codex` | 检查 `~/.codex/auth.json`（`codex login`） | 支持 |
| `gemini-cli` | **Gemini CLI** | `gemini` | 检查 `~/.gemini` 凭证或 Key | 支持 |
| `kimi-code` | **Kimi Code CLI** | `kimi` | 检查本机登录状态（`kimi login`） | 支持 |
| `qwen-code` | **Qwen Code CLI** | `qwen` | 检查 `~/.qwen` OAuth 或 Key | 支持 |
| `deepseek-harness` | **DeepSeek Harness** | `dsh` | 检查本机环境变量与凭证 | 支持 |
| `qoder` | **Qoder CLI** | `qodercli` | 检查 `~/.qoder*` 凭证（`qodercli login`） | 支持 |
| `codebuddy` | **CodeBuddy CLI** | `codebuddy` | 检查本机 Token 与登录配置 | 支持 |
| `workbuddy` | **WorkBuddy (腾讯)** | `workbuddy` | 检查本机凭证与工作区授权 | 支持 |
| `taiyi` | **太一工作 CLI** | `taiyi` | 检查本机 Token 与配置 | 支持 |
| `iflow` | **iFlow CLI** | `iflow` | 检查本机 Token 与环境配置 | 支持 |
| `trae` | **Trae CLI** | `trae` | 检查本机 Token 与登录状态 | 支持 |
| `cursor-agent` | **Cursor Agent CLI** | `cursor-agent` | 检查本机 Token（`cursor-agent login`） | 支持 |
| `opencode` | **OpenCode / ACP** | `opencode` | 检查 `~/.local/share/opencode/auth.json` | 支持 |
| `pi` | **Pi Coding Agent** | `pi` | 检查本机 Token 与环境配置 | 支持 |

> 如果某个工具在你的终端里能用、扫描却没找到，通常是因为它在自定义目录里——用 `command -v <命令>`（Windows 用 `where.exe <命令>`）查出路径后，填进该卡片的「自定义可执行文件路径」重新扫描即可。

---

## 二、为什么在 MateOne 里切工具和追问这么快？

很多包装器每次发消息都重新冷启动一次进程，光握手就要等两三秒。

- **长会话自动保活**：对于 `kimi`、`opencode`、`gemini`、`qoder`、`qwen`、`iflow` 和 `codex` 这类支持常驻对话协议的工具，第一次问问题时完成启动和目录握手，同一目录下继续追问直接复用这个会话进程，通常几十毫秒内就开始往外吐字。
- **闲置自动回收，不占内存**：同一套参数最多保留 2 个常驻进程，闲置 3 分钟后自动释放；你也可以随时点聊天顶部的用量条打开 **Monitor** 手动清理。
- **遇到没登录马上告诉你**：启动前或握手阶段发现本机凭证失效，会立刻提示你缺失的登录命令（比如 `kimi login`），不再傻等超时；而且你可以当场切换到「本地桥接」继续问。

---

## 三、两种凭证怎么选：「原生 CLI 登录」vs.「本地桥接」

在输入框底部选好一个 CLI 后，可以在凭证开关里随时切换这两种模式：

### 1. 原生 CLI 认证（默认推荐给已有官网账号的人）
- **适合谁**：你已经在终端登录了对应官方账号（如 Claude Pro/Max、ChatGPT Plus/Pro、Google/Kimi 账号）。
- **怎么工作**：MateOne 直接沿用你电脑上原有的登录状态、额度池和工具能力，不需要再复制一份密钥贴进工作台。

### 2. 本地桥接转发（不用官网账号也能用全部 CLI）
- **适合谁**：你想拿 **本机 Ollama / Magpie / LM Studio**，或你在 MateOne 里配好的其他模型 Key，去驱动任意一个 CLI 的代码编辑和工具能力。
- **怎么工作**：由运行在本机 `:8081` 的模型桥接服务充当中转站在背后接管请求——无论前端调用的是 OpenAI（如 Codex、OpenCode、Qwen）、Anthropic（如 Claude Code、Kimi）还是 Google GenAI 协议（如 Gemini CLI），都会在本机实时转换成你指定模型的接口格式并转发过去。

> 发送代码前记得看一下右下角或凭证栏：选了「本地桥接 + 本地 Ollama」，代码只会留在本机；如果接的是云端 API 或 Magpie 里的云端路由，代码仍会发向对应的外部服务。

---

## 四、常见报错排查

| 你看到的提示 | 常见原因 | 怎么处理 |
| --- | --- | --- |
| 提示 `[CLI_LOGIN_REQUIRED]` | 当前选了「原生认证」，但这台电脑还没登录对应 CLI | 按提示在终端运行登录命令（如 `codex login`、`kimi login`），或者把凭证切换成「本地桥接」 |
| 返回空内容 / `(CLI completed without text output)` | 本地代理环境变量抢了回环流量，或桥接目标服务没开 | 确认已关闭对 `127.0.0.1` / `localhost` 的全局代理干扰；若用桥接，检查 Ollama (`11434`) 或 Magpie (`3425`) 是否已启动 |
| 扫描显示未安装，但终端里明明能运行 | 工具装在 nvm / Volta / mise / 自定义目录下 | 运行 `command -v <命令>` 把完整路径填入设置页的「自定义二进制路径」 |
| 想看这一轮 CLI 到底调用了什么工具 | 需要核对执行的命令、参数或耗时 | 点开消息下方的执行折叠卡，或打开右侧「Monitor」面板查看活跃任务与输出细节 |
