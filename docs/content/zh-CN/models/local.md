# 用本机 Codex，或导入本地模型

先分清电脑上正在运行的是什么。Codex、Claude Code、Kimi Code、WorkBuddy、CodeBuddy、太一工作、Aider、Copilot、Goose、Amp、Droid、Cline、Kiro、Augment、Kilo、Crush、Vibe、OpenHands、Rovo Dev、Roo Code、Plandex 等 **30 个工具**（16 款支持 ACP 暖连接）属于能读写项目的本机命令行工具（CLI），面板支持「仅 ACP」筛选、自动模型探测、单个/批量测活与原生图片直传。Ollama、LM Studio、Magpie 等应用提供模型服务。两类入口都在「模型供应商」里。

## 沿用 Codex 登录

**更多 → 模型供应商 → 本机 CLI 对端** → Codex → **对话接入**

在平时使用 Codex 的终端运行以下命令。第一条检查工具是否可用，第二条查看登录状态。若提示未登录，先运行 `codex login` 完成授权。

```bash
codex --version
codex login status
```

打开 **更多 → 模型供应商 → 本机 CLI 对端**，点「重新扫描本机 CLI」。找到 Codex CLI，确认已识别并打开「对话接入」。在「凭证与路由」里选 **原生 CLI 认证**。

![Codex 已登录时，保留「自动（CLI 默认模型）」即可沿用本机选择。](../../../public/screens/zh-CN-cli.webp)

终端能运行、这里却找不到时，可用 `command -v codex`（macOS 或 Linux）或 `where.exe codex`（Windows）查找可执行文件，填入「自定义二进制路径」后重新扫描。这里只填程序路径。

## 让 Codex 使用 GPT-6.3 Astra

如果 Codex 自己的默认模型已经是 `gpt-6.3-astra`，MateOne 里选择「自动（CLI 默认模型）」。这样启动新任务时，工作台不额外指定一个旧型号。若你曾手动选过其他型号，先把它改回「自动」。

回到「新建」，打开输入框下方的模型选择器，选 **Codex CLI (CLI)**。先选「Plan 只读」，请它「说明当前目录有哪些文档，不修改文件」。确认它读到的是目标目录，再决定是否允许编辑。

![看输入框下方的 CLI、权限和认证方式。顶部引擎名和本次选中的来源可能不同。](../../../public/screens/zh-CN-native.webp)

如果只是想在终端临时试用该型号，可以运行 `codex -m gpt-6.3-astra`。这只影响这次启动，不会替 MateOne 更改默认模型。若账号没有该型号，请以 Codex 实际可选的模型为准。

## 导入本地模型

先在 Ollama 或 LM Studio 里加载一个模型并试问一句。然后点 **从本地应用导入**，找到对应服务，核对地址和模型数。比如图中 Ollama 已发现一个模型，就点这一行的「导入」。

![同一台电脑可以运行多个服务。只导入你准备使用的那一行。](../../../public/screens/zh-CN-local.webp)

扫描默认检查 Magpie 的 `3425`、Ollama 的 `11434`、LM Studio 的 `1234` 和 llama.cpp 的 `8088`；用 Docker Compose 运行时还会自动探测宿主机上的 Ollama 与 LM Studio。显示离线时先检查服务是否启动。能连接但模型数为零时，先加载模型再重新扫描。

使用团队后端时，先确认[本机引擎已连接](../start/settings.md)。本地扫描和把来源保存到账号是两个步骤。若仅在本机试用且后端不可用，可以先从新对话的本地模型列表选择已发现的模型。

在模型服务所在机器上选用对应命令，示例使用默认端口。列表为空说明服务已响应，但没有返回模型 ID。

```bash
# Ollama
curl -fsS http://127.0.0.1:11434/api/tags

# LM Studio
curl -fsS http://127.0.0.1:1234/v1/models
```

## 接入 Magpie

已经在 Magpie 里配好了模型？保留现有配置，在 MateOne 里接入这一个网关，就能查看它开放的模型。要用 Codex 读取仓库，仍需单独安装并配置 Codex CLI。

1. 启动 Magpie 应用，确认要用的模型或路由组已启用。打开 MateOne 的「更多 → 模型供应商 → 从本地应用导入」，扫描并导入 Magpie。
2. 已经有 Magpie 来源时，选中它，在 Magpie Router 旁点「同步 Magpie 模型」。核对模型名称和 ID，路由组也可能显示为一个 ID。
3. 新建对话，选中刚才的来源，发一条不含项目内容的短消息。能列出模型后，还要确认它确实能回复。

**扫描不到时**，用浏览器打开 [Magpie 服务标识](http://127.0.0.1:3425/api/hello)，检查返回的名称是否为 `magpie`。默认扫描会请求 `http://127.0.0.1:3425/v1/models`。如果改过端口，可以手动添加 Magpie 供应商，按实际端口填写 OpenAI 兼容地址，例如 `http://127.0.0.1:3425/v1`。需要认证时，在供应商设置中填写网关要求的凭证。

**发送前看一眼路由。** 本机地址只说明请求先到这台电脑上的 Magpie。路由组仍可能调用云端模型，使用私有代码前请确认最终服务和计费账号。

[Magpie · 接入 Magpie](https://usemagpie.ai/docs/integrate)
