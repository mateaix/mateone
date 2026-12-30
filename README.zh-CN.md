[![MateOne · 多个智能体，一个工作台。](docs/public/readme/zh-CN-cover.png)](docs/public/readme/zh-CN-cover.svg)

[English](README.md) · **简体中文** · [日本語](README.ja.md) · [Español](README.es.md) · [한국어](README.ko.md)　｜　[产品介绍](docs/content/zh-CN/start/product.md) · [快速开始](#快速开始) · [桌面应用](docs/content/zh-CN/start/quickstart.md) · [双平面系统架构](#双平面系统架构)

[GitHub · 源代码](https://github.com/mateaix/mateone) · [发行版本](https://github.com/mateaix/mateone/releases) · [Issues](https://github.com/mateaix/mateone/issues)

> **前后端同仓开源（Rust + Java）** · **个人使用免 Java** · **30 款编程 CLI（16 款 ACP）** · **不采集遥测** · **5 种界面语言** · **Apache 2.0**

**用任意模型驱动任意编程 CLI——并排对照、本机脱敏、整套可私有化部署。**

通过内置 Rust 桥接层，用你现有的订阅、API Key 或本地 Ollama / Magpie 统一驱动 **30 款本机编程 CLI**（Claude Code、Codex、Gemini、Kimi、Aider 等），并在请求离开本机前自动脱敏密钥与私网地址。在 Arena 里并排对比、用隔离 Git Worktree 并行开发、本机逐行审阅 Diff；需要团队权限、IM 审批与成本管控时，再按需启用同仓 Apache 2.0 的 Java 服务端。

[试发第一条消息](docs/content/zh-CN/start/quickstart.md) · [接入本机 CLI](docs/content/zh-CN/models/supported-clis.md) · [审查补丁](docs/content/zh-CN/workspace/diff-review.md) · [配置审批](docs/content/zh-CN/workspace/automation-and-goals.md)

![MateOne v0.3.3 实机演示 — 30 款 AI CLI 与实时 Diff、代码与 Git、Rust 多数据库自动脱敏、SSH 对抗性审查、彩色 API 测试、知识库与交互式 Artifacts](docs/public/readme/mateone-demo.gif)

## 一支智能体团队如何协同工作

一个目标自动拆分为三条隔离的 Git Worktree 并行推进，汇聚至人工审批门禁后产出干净且可追溯的补丁。

[![多智能体协同 — 一个目标、三条隔离工作树、一份已验证补丁](docs/public/readme/zh-CN-orchestration.png)](docs/public/readme/zh-CN-orchestration.svg)

## 一眼看懂 MateOne

| 模块 | 现在能直接做什么 |
| --- | --- |
| **应用频道、托管项目与免命令行运行** | 内置 11 款 3D 图标场景应用、组合套装与 `/app` 自定义生成，可一键装配给伙伴。每个项目独享目录与无感本地 Git 快照/隔离副本，**不用开命令行**即可一键启动 Node / Python / 静态网页 / Blender 工程（实时日志 + `SIGTERM` 优雅停止）、配置零 Cron 定时任务（`每天 08:30` / `工作日 09:00` / `每小时`），并在设置页检测与一键安装 `Node.js`、`Python 3`、`uv/uvx`、`Git`、`Blender 3D`（`brew` / `winget`）。右侧检查器原生预览图片与 Three.js 3D `.glb` 模型。 |
| **30 款编程 CLI + 本地桥接** | 自动发现 9 款国内生态和 21 款全球生态 CLI（16 款 ACP 暖连接 + Codex App Server），读取 TOML/JSON/YAML 默认模型并过滤损坏的 shim。支持仅看 ACP、单个或批量只读测活，也能用 Ollama、LM Studio、Magpie 或自有 Key 驱动任意 CLI。 |
| **模型对比（Arena）与共识辩论** | 内置 `本地 vs 云端`、`模型 vs CLI`、`CLI vs CLI` 预设和 A ⇄ B 互换。开启**盲测**后，互审与裁判阶段也会隐藏模型名；支持行级 Diff（仅看差异 + 折叠展开）、速度/相似度/费用汇总、**W-L-T 榜**、复制或下载 `.md` 报告，快捷键 `Alt+B` / `Alt+D`。 |
| **四协议原生图片多模态** | 剪贴板粘贴或拖拽图片，支持灯箱内画笔批注。Rust `llm-bridge` 在 **OpenAI Chat ⇄ Responses ⇄ Anthropic ⇄ Gemini** 之间实时转换图片格式，并直传 `codex`、`opencode`、`aider` 和 ACP 对端。 |
| **并行智能体团队与 Git Worktree** | 多成员在各自独立的 Git 工作树里并行改代码，支持 **Split / Unified 双模式 Diff**、文件过滤与轮次后自动刷新，智能代码块（换行 / 折叠 / 一键预填终端）、富信息回滚预览、扁平化工具调用卡片与审批确认。 |
| **日常顺手功能** | 双栏模型选择器与直达推理强度条、沙箱 HTML 实时预览与 Markdown/HTML/PDF 交付物卡片、会话内双角色并行小队、伙伴与群聊实时工作室（历史记录、实时计时与工具状态）、主动式技能与 MCP 演练场（`team_*` / `plugin_*`）、可视化 Cron 构建器、**8 大 IM 平台**与 12 周活跃热力图。 |
| **个人单机 → 企业级控制平面** | 个人本机走免 Java 的 SQLite 模式，启动就能用；团队/企业可切换混合模式或 Docker Compose，开启多租户 RBAC、Flyway V6/V7 持久化、策略治理控制台、实时 SSE 事件流、IM 审批卡派发、真实 SSH/云沙箱算力卸载与高管 ROI 账本。 |
| **SSH 运维工作台与远程回家网关** | 纯 Rust 组件化 SSH 工作台（`/ssh`，零 C 依赖）：`~/.ssh/config` 自动同步、钥匙串/SSH Agent 认证、JumpHost 多跳与端口转发、多标签/分屏 `xterm.js` WebGL 终端、双栏 SFTP 拖拽上传与 LF/CRLF 编辑器、高危拦截与**对抗性审查**门禁、SQLite 审计账本、终端录像回放、批量执行及 13 个 `ssh_*` MCP 工具。单端口家庭远程网关支持配对解锁、Wake-on-LAN（WOL）、SSH 节点密钥分发与远程终端。 |
| **浏览器操作、桌面操控与 Android ADB** | 桌面端内置 Chrome/Edge MV3 扩展（`apps/chrome-extension`）与隔离 Chrome CDP 引擎，默认 `sidebar` 或扩展未连时自动回退并补全裸域名。macOS / Windows / Linux 三端 Computer Use（13 项接口对等、可见启动与中英文别名、宿主防误触与热键拦截）及 Android ADB 共暴露 43 个自动化 MCP 工具（`:8084/mcp` 总计 89 个），CLI 与直连云端/本地/BYOK 模型均可直接调用。 |
| **桌面端签名自动更新** | 自 `v0.2.0` 起内置 Tauri v2 Ed25519 签名校验应用内自动更新（GitHub Releases 主源 + Gitee `docs/releases/latest-gitee.json` 回退）。 |
| **纯 Rust 代码与 Git 工作台（`/git`）** | 免 IDE 四页签工作台（`mateone-git-studio`）：待提交与双栏 Diff（右键删除/放弃/加 `.gitignore`/定位）、彩色 SVG 拓扑提交历史、多标签虚拟化代码阅读（按需 Blame、`⌘P`/`⌘⇧F`/`⌘F`/`⌘⇧O`、标签右键全部关闭/关闭其他、8 标签 LRU 内存上限）与统一 PR 评审页签。针对大仓完成有界读取、零拷贝 `Arc` 缓存与提交后自动刷新。 |
| **Artifacts、自动审批、护眼绿与导出打印** | `/artifacts` 工作室（`mateone-artifact-engine`、隔离域 `/a/{ref}/`、11 个 `artifact_*` MCP 工具、Three.js PBR 3D 评论锚点），`默认 / 自动审批 / 完全访问 / 规划` 权限模式，护眼绿主题与全页字号缩放（`90%–125%`），**CJK 感知智能表格**与全屏弹窗，完整 GFM HTML 导出与原生桌面打印/PDF（`desktop_print_webview`）。前端主包瘦身 **−56.8% gzip**。 |
| **多数据库、接口与工具箱及 `v0.3.2` 升级** | 零 OpenSSL [多数据库工作台](docs/content/zh-CN/workspace/workbench-tools.md)（PostgreSQL、MySQL、SQLite、ClickHouse、Redis、MSSQL、MongoDB、ER 图、三层安全审计与 7 个 `db_*` MCP 工具）；[接口与测试、容器/K8s 与统一日志](docs/content/zh-CN/workspace/workbench-tools.md)及 **⌘K 极客离线工具箱**（右工作台内嵌全屏）；桌面端右键「打开方式」直达[代码与 Git](docs/content/zh-CN/workspace/diff-review.md)、[状态与设备](docs/content/zh-CN/workspace/automation-and-goals.md)、`/goal` 自治循环、嵌入式工作流、强退任务自动续跑与 Codex 预热池。 |
| **Knowledge Vault、原生 FFI 与 `v0.3.3` 升级** | Obsidian 兼容本地 **Knowledge Vault** 知识库（`~/.mateone/vault/`、`[[wikilink]]` 图谱、DLP 脱敏、BM25 + Semantic + PPR + ACT-R + MMR 混合检索，新增 3 个 MCP 工具至 **`89` 个**）；原生 macOS CG/AX FFI（Computer Use 最高提速 1000×）与 43 个自动化工具结构化 JSON 摘要；SSH 主从渐进披露、100% 宽度双栏 SFTP（`Ctrl+\`` 共享终端）与 7 项主机监控升级；类 IDEA 全局代码搜索、大仓 Worktree 性能治本、API Studio 彩色 JSON 折叠搜索、`UiWorkbenchShell` 及 **Quiet Mineral & Ink** 五套主题体系。详见 [v0.3.3 发布说明](docs/releases/zh-CN/0.3.3.md)。 |

## 快速开始

### 从源码启动个人工作台

准备好 Git、Make、稳定版 Rust、Node.js 22.12+ 和 npm。首次使用时克隆仓库，已有源码可跳过下面两条命令。

```bash
git clone https://github.com/mateaix/mateone.git
cd mateone
```

在仓库根目录启动工作台。

```bash
npm --prefix apps/web ci
make start
```

保持终端运行。打开 [127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local)，[接入一个模型](docs/content/zh-CN/start/quickstart.md)，不带附件发送「只回复 OK」。收到回复说明模型连接可用。本机 CLI 也可能把提示词和代码发送到云端。

### 用 Docker Compose 启动团队工作台

团队试用请在可信开发网络中，从仓库根目录单独启动。Compose 会发布数据库和引擎端口，请先在 `.env` 中更换默认凭据。

```bash
test -f .env || cp .env.example .env
```

`POSTGRES_PASSWORD` · `MATEONE_JWT_SECRET` · `MATEONE_CRYPTO_KEY`

```bash
docker compose up --build -d
docker compose ps
```

[MateOne](http://127.0.0.1:3000) · [安装与排查](docs/content/zh-CN/start/quickstart.md) · [连接模式](docs/content/zh-CN/support/config-schema.md)

> 产品说明写着「删除后 10 秒内可撤销」。测试同事却说，第 6 秒按钮就没了。

## 1 · 比较方案

**第 0 秒删掉「周报」，第 6 秒又删掉「预算」。第 9 秒点撤销，能找回哪一条？**

打开「对比 PK」（或点快捷对局 `本地 vs 云端`、`模型 vs CLI`、`CLI vs CLI`），给双方发同一个问题，要求画出第 6、9、10 秒的界面。按 `Alt+B` 开启**盲测模式**聚焦推理质量，再按 `Alt+D` 切到**差异对比**并开启「仅看差异」，一眼找出隐含分歧。

| 两种可能的设计 | 第 9 秒撤销「预算」后 |
| --- | --- |
| 新提示顶掉旧提示 | 「周报」的按钮早在第 6 秒就消失了，用户少了 4 秒。 |
| 每条笔记独立计时 | 「周报」还有 1 秒可以撤销。恢复「预算」不会改变它的期限。 |

[![模型对比 · 为同一份需求选择两个模型](docs/public/readme/zh-CN-arena.png)](docs/public/screens/zh-CN-arena.webp)

如果每条笔记都该有完整的 10 秒，验收用例可以这样写。**第 9 秒恢复「预算」后，「周报」的撤销按钮还在。到第 10 秒，它才消失。**

回答完成后，可查看汇总条（速度差与倍率、相似度、Token 与单槽费用），标记**平局**或采纳胜方以更新本地 **W-L-T 胜率排行榜**，一键复制或下载 `.md` 对比报告；也可点击「发起共识辩论」，让双方互相找漏洞并由裁判汇总假设。互审和汇总会增加模型调用。

[试一次需求评审](docs/content/zh-CN/start/quickstart.md) · [模型对比](docs/content/zh-CN/workspace/arena.md)

## 2 · 协同开发

**把刚才的决定带进仓库。** 在桌面端选好工作目录，从 **30 款本机编程 CLI**（Claude Code、Codex、Gemini CLI、Kimi Code、Qoder、Qwen Code、CodeBuddy、WorkBuddy、太一工作、Aider、Copilot、Goose、Amp、Droid、Cline、Kiro、Augment、Kilo、Crush、Vibe、OpenHands、Rovo Dev、Roo Code、Plandex 等）中任选其一，先问一个能用代码回答的问题。

```text
请找出删除笔记、显示撤销提示和清理计时器的代码，列出文件名和函数。
第二次删除会不会清掉第一条的计时器？请给出依据。
先写一条能复现问题的测试，等我确认后再改实现。
```

只查计时器时，用 `@` 选取相关文件或直接粘贴批注截图即可。需要分工时，在[智能体团队](docs/content/zh-CN/workspace/automation-and-goals.md)里给两位成员分配独立工作树再点「拆解并执行」。

![智能体团队 · 多角色在隔离 Git Worktree 中并行协作](docs/public/readme/zh-CN-team.png)

在对话旁打开 `/diff` 逐行审阅改动，检查计时器是否按笔记编号保存，再看测试有没有覆盖连续删除。**`/review` 会立即发送未暂存的差异。** 已经执行过 `git add` 的内容要单独核对。使用云端模型前请确认代码允许外发。

[![代码审查 · 在工作台右侧检查 Git 差异](docs/public/readme/zh-CN-diff.png)](docs/public/screens/zh-CN-diff.webp)

[本机工具](docs/content/zh-CN/models/supported-clis.md) · [代码审查](docs/content/zh-CN/workspace/diff-review.md)

<details>
<summary>工作台快捷操作与运行监控</summary>

- `/connect` 接入模型、本机引擎或消息机器人，`/hire` 创建伙伴，`/app` 创建自定义场景应用，`/task` 新建任务。
- `@伙伴名` 调用指定伙伴，同时选择两位伙伴可并排比较结果；PK 中支持 `Alt+B`（盲测）与 `Alt+D`（差异视图）。
- 在对话里确认或拒绝工具权限，按轮次检查变更集，回滚前先确认相关文件没有后续改动。
- 在 Monitor 查看当前会话用量、12 周活跃热力图与本机进程，随时释放闲置 ACP/Codex 暖连接池。
- 支持粘贴/拖拽图片并做行内批注回传、快捷工作区浮层（多目录 Extra Dirs / Git Worktree / 最近项目）、语音听写、顶部固定 Plan/Todo 进度条、交互式单选/多选追问卡片，以及多选导出 Markdown / 2× PNG 分享卡。
- 支持自定义侧栏导航排序/置顶/隐藏、阅读字号缩放（`⌘-`/`⌘+`/`⌘0`）与用户气泡样式切换，以及 `⌘F` 会话内查找和 `⌘/` 快捷键速查表。
- 在设置中切换简体中文、英语、日语、西班牙语或韩语。

</details>

## 3 · 团队交付

**删完「周报」后刷新页面，撤销按钮还要留着吗？** 如果实现和测试都默认刷新会清空提示，测试全绿也回答不了这个问题。发布前把决定交给负责人，并留下可追溯的记录。

1. 在工作流里并行检查文案和回归结果。文案写了什么，测试就要覆盖什么。
2. 把两份结果交到审批节点。负责人确认刷新后的行为，必要时补上用例再通过。
3. 审批通过后，工作流会继续执行你配置的步骤。发布动作需要单独配置和验证。

中途切走了？回到任务收件箱，先看「待你确认」。暂时顾不上的任务可以延后两小时。

[![团队交付 · 两条并行检查汇合到人工审批节点](docs/public/readme/zh-CN-approval.png)](docs/public/screens/zh-CN-approval.webp)

[流程审批](docs/content/zh-CN/workspace/automation-and-goals.md) · [定时任务](docs/content/zh-CN/workspace/automation-and-goals.md)

## 和常见 AI 编程工具的区别

| 对比项 | 单 CLI 终端包装器 | 客户端开源 + 闭源云后端 | **MateOne** |
| --- | --- | --- | --- |
| **服务端源码** | 无 / 仅本地脚本 | 闭源托管服务端 | **Rust + Java 同仓开源（Apache 2.0）** |
| **不登录能不能完整用** | 仅单终端可用 | 团队与同步能力绑定云账号 | **单机完整可用（免 Java SQLite）** |
| **支持编程 CLI 数量** | 1 款 | 通常 3–5 款 | **30 款 CLI**（16 款 ACP 暖连接 + 批量测活） |
| **用本地 Ollama / Magpie 驱动 CLI** | 手工改环境变量 | 受限或需走云端路由 | **内置 Rust 四协议多模态桥接** |
| **Arena 对比与共识辩论** | 无 | 无 | **盲测、Diff、W-L-T 榜、`.md` 导出** |
| **使用统计** | 视项目而定 | 官方包常默认开启上报 | **无统计 SDK，不回传使用数据** |

## 选择连接模式

| 你的环境 | 选择模式 | 工作在哪里完成 |
| --- | --- | --- |
| 自己电脑上用（免 Java / 免数据库） | 纯本地模式（免 Java） | 本机引擎读取选定目录，调用已安装的 CLI。 |
| 团队账号，电脑上有自己的仓库 | 混合模式 | Java 管理团队账号、共享会话和审批；本机 Rust 引擎处理本地文件、Git 与 CLI。 |
| 只有浏览器，或只运行了容器服务端 | 仅远程后端 | 团队后端调用它自己能访问的模型与目录。 |

[连接设置](docs/content/zh-CN/support/config-schema.md) · [本地数据与备份](docs/content/zh-CN/security/data-privacy.md)

## 双平面系统架构

**为什么能看见团队会话，却读不到本机仓库？** 这两次操作走的是不同的路径。混合模式下，工作台向 Java 请求团队数据，也能直接访问本机 Rust 引擎。Java 还可以调用后端配置的 Rust 服务，图中用虚线标出。

[![双平面架构 · 工作台、Java 控制面、Rust 执行面与数据去向](docs/public/architecture.zh-CN.png)](docs/public/architecture.zh-CN.svg)

桌面端与 Compose 均统一使用 Rust 端口 `8081–8084`。排查 `/diff` 失败时，先确认工作目录在哪台机器上，再检查对应的 `agent-runtime`。本机运行的 CLI 也可能访问云端模型。

[技术架构](docs/content/zh-CN/support/architecture-dev.md) · [桌面打包](docs/content/zh-CN/support/architecture-dev.md) · [架构说明](ARCHITECTURE.md)

## 隐私与本地数据

- **不采集使用统计。** 源码构建和桌面安装包都不含第三方统计 SDK，也没有后台上报或强制云账号。
- **凭证本地加密。** API Key 用 AES-256-GCM 存在本地，执行记录带 SHA-256 哈希链便于核对改动。
- **发往哪儿看得见。** 提问前可以确认当前走的是本地 Ollama / LM Studio、云端 API 还是 Magpie 路由组。

## 进一步了解

同时在用 Codex、Claude Code 或 Gemini CLI？[比较 Orca、T3 Code、AionUi、cmux、Happy 和 MateOne 怎样管理本机 CLI](docs/content/zh-CN/start/product.md)。

已经在 Magpie 里配置了模型和路由组，可以[直接接入 Magpie](docs/content/zh-CN/models/supported-clis.md)，再从工作台同步模型列表。

- **使用工作台** · [用户手册](docs/USER_GUIDE.md) · [13 篇 AI 编程实战攻略](docs/content/zh-CN/playbooks/prompt-engineering.md) · [对抗式 Review 闭环](docs/content/zh-CN/playbooks/adversarial-review.md) · [30 款本地 CLI 与模型桥接](docs/CLI_AND_BRIDGE.md) · [Blender 3D 与 MCP 教程](docs/content/zh-CN/workspace/blender-mcp.md)
- **部署与集成** · [本地开发、桌面端与团队部署](docs/DEPLOYMENT.md) · [API 参考](docs/API.md) · [架构说明](ARCHITECTURE.md)
- **参与项目** · [贡献指南](CONTRIBUTING.md) · [治理模型](GOVERNANCE.md) · [行为准则](CODE_OF_CONDUCT.md) · [支持与求助](SUPPORT.md) · [更新日志](CHANGELOG.md) · [v0.3.1 发布说明](docs/releases/zh-CN/0.3.1.md) · [v0.3.0 发布说明](docs/releases/zh-CN/0.3.0.md) · [安全问题反馈](SECURITY.md) · [全部文档](docs/README.md)

## 求助与参与贡献

[报告缺陷](https://github.com/mateaix/mateone/issues/new?template=bug_report.yml) · [提出功能建议](https://github.com/mateaix/mateone/issues/new?template=feature_request.yml) · [私下报告漏洞](SECURITY.md)

反馈时附上系统、连接模式、复现步骤和预期结果，删去密钥、私有路径与项目内容。首次贡献可以从复现一个安装问题开始，把缺失的检查步骤补到[五语指南](docs/README.md)。

MateOne 使用 [Apache 2.0 许可证](LICENSE)（详见 [NOTICE](NOTICE)）。
