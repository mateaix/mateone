# 更新日志

这里汇总 MateOne 正式版本的重点更新与升级说明。如需查看完整变更记录或下载安装包，请访问 [GitHub Releases](https://github.com/mateaix/mateone/releases)、[Gitee Releases](https://gitee.com/mateos/mateone/releases) 或仓库根目录的 [CHANGELOG.md](https://github.com/mateaix/mateone/blob/main/CHANGELOG.md)。

## v0.3.3 — 2026-12-30

完整记录：[docs/releases/zh-CN/0.3.3.md](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.3.md) · [English](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.3.md)

- **Obsidian 兼容本地 Knowledge Vault 知识库**：新增 `~/.mateone/vault/` 双向 Markdown + `[[wikilink]]` 图谱同步、写入前 DLP 脱敏、混合检索（BM25 + Semantic + PPR + ACT-R + MMR）、低风险自动演化与冲突队列、关系图谱视图、SSH/DB 自动结晶及 3 个新 MCP 工具（`:8084/mcp` 总计 **`89` 个**）。
- **原生 macOS CG/AX FFI 与结构化 MCP 摘要**：`computer_list_windows` 由 `20,000 ms` 降至 **`21.3 ms`**（过滤 **`4.6 ms`**），`computer_get_window_state` 降至 **`15.5 ms`**，`computer_status` 降至 **`4.9 ms`**；为 43 个自动化 MCP 工具统一附加结构化 JSON 摘要。
- **SSH 运维重构与 7 项主机监控升级**：主从渐进披露（选主机后再展子菜单）、100% 宽度双栏 SFTP + 可折叠共享底栏终端（`Ctrl+\``）、默认单栏多终端标签切换，以及监控栏去重、虚拟挂载过滤、容器日志/AI 排查、OS 智能日志预设、服务 `Start`、探针修复与一键连接。
- **代码与 Git、多数据库与 API Studio 深度打磨**：新增类 IDEA 全局模糊搜索、代码阅读右键菜单与划词 AI 浮条、大仓 Worktree 折叠与 180 行 Diff 窗口化、Rust `spawn_blocking` + `porcelain=v2`（`git/context` `317 ms` → `194 ms`）、`status` 预热去重与直达目标文件；完善多数据库 SQL 控制台与 AI 问数；修复 API Studio `User-Agent` / `gzip` / Chrome cURL / `queryParams`（12/12 在线接口通过）并新增彩色 JSON 折叠搜索。
- **`UiWorkbenchShell` 与 Quiet Mineral & Ink 统一配色**：全宽顶栏组件化复用，5 套主题全面落地低饱和矿物色与语义芯片令牌，清除 `#38bdf8` 与浅色裸写 `*-400`；同步完成五语 Diátaxis 文档架构（236 页）。

## v0.3.2 — 2026-12-29

完整记录：[docs/releases/zh-CN/0.3.2.md](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.2.md) · [English](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.2.md)

- **纯 Rust 代码与 Git 工作台**：集成待提交（虚拟化列表、双栏 Diff、右键删除/忽略）、SVG 提交拓扑图、多标签代码阅读器（按需 Blame、8 标签 LRU 缓存、右键批量关闭）、统一 PR 工作台、自动刷新以及 14 组桌面端右键「打开方式」文件关联。
- **纯 Rust 多数据库与三层安全审计**：零 OpenSSL 支持 PostgreSQL、MySQL、SQLite、ClickHouse、Redis、MSSQL 与 MongoDB，含自动识别、多 Tab SQL、虚拟化网格、交互式 ER 图、数据源巡检、AST SQL 守卫、防绕过脱敏、TOCTOU 审批令牌、SHA-256 哈希链审计账本及 7 个 `db_*` MCP 工具。
- **接口与测试、容器/K8s 与统一日志**：新增 HTTP 发送器（`{{var}}`、断言、cURL/OpenAPI 导入）、HAR 对比、PRD 验收清单、Docker/K8s 只读总览及统一日志检索（支持 TraceID 与 AI 报错归因）。
- **⌘K 极客离线工具箱**：零侧边栏占位的 6 项离线工具（JWT、Cron、JSON Diff、正则、编解码/时间戳、本机端口），支持悬浮胶囊最小化与右侧工作台内嵌全屏。
- **Artifacts 3D 工作室与状态与设备**：新增纯 Rust 隔离运行域、Three.js PBR 3D 空间评论锚点、11 个 `artifact_*` MCP 工具（本地 MCP 总计 **86 个**）；升级 SSE 实时设备状态、二维码配对、WOL 与独立终端。
- **`/goal` 自治循环、体验与性能**：精简旧版独立页为伙伴群聊 + `/goal` 与嵌入式 `/workflow`；新增 4 档权限模式、收件箱分诊修复、强退任务自动续跑、Codex 预热池与实时状态、Office/PPTX 预览下载、中文路径解码、护眼绿主题、原生 PDF 打印与 CJK 感知智能表格。

## v0.3.1 — 2026-12-27

完整记录：[docs/releases/zh-CN/0.3.1.md](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.1.md) · [English](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.1.md)

- **跨平台 SSH 与自动化运维工作台（`/ssh`）**：纯 Rust 组件化拆分（零 C 依赖），支持本机 SSH 配置自动同步、钥匙串与 SSH Agent 认证、多跳跳板机与端口转发；提供多标签/分屏 WebGL 终端、双栏 SFTP 拖拽上传与 LF/CRLF 编辑、高危命令拦截与对抗性审查门禁、SQLite 审计账本、终端录像回放、批量运维及 13 个 `ssh_*` MCP 工具。
- **远程连接与家庭网关**：新增单端口 Rust 远程访问引擎，支持软件放在家中电脑时远程访问工作台与交互终端，含配对解锁门禁、Wake-on-LAN（WOL）唤醒、SSH 节点密钥管理、无锁指标采集、零缓冲代理与守护自启动。
- **浏览器自动化（扩展 + 隔离 Chrome + 三目标路由）**：内置打包 MV3 浏览器扩展（支持 6 位配对码、WS 首帧鉴权、域名策略、重定向拦截、标签脱敏、安全上传、控制台/网络观测及网页快剪），配合内置隔离 Chrome CDP 引擎与自动回退、裸域名补全，暴露 18 个 `browser_*` MCP 工具。
- **桌面操作（Computer Use）与 Android ADB 自动化**：实现 macOS / Windows / Linux 三端 13 项驱动接口对等，支持可见启动应用与常用中英文别名映射、窗口/AX 元素检查、桌面截屏、键鼠与多步编排；内置宿主防误触、危险热键拦截、密码框拒填与暂停开关；新增 Android ADB 自动化（`computer_*` 18 个 + `android_*` 7 个，本地 MCP 总计 73 个工具）。
- **直连模型原生 MCP 工具调用闭环**：云端、本地与自定义 BYOK 模型均已接入统一本地 MCP 工具调用循环，支持流式 `tool_calls` 组装、优先读取 `structuredContent`、超大截图 base64 脱敏与自动回退。
- **云端网关、界面打磨与依赖升级**：完善云端渠道调度、别名与折扣展示、模型选择器来源品牌图标、三端无边框标题栏与排版细节、伙伴开场词截断修复、定时任务 P0 修复，并升级全栈依赖。

## v0.3.0 — 2026-12-25

完整记录：[docs/releases/zh-CN/0.3.0.md](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.0.md) · [English](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.0.md)

- **应用频道与 3D 图标体系**：内置 11 款场景应用（含 Blender 3D 创作）、3 套精选组合、32 款 3D 图标 × 10 组配色，对话内 `/app` 自定义生成并支持一键装配伙伴。
- **托管项目与无感本地 Git**：自动建立目录与磁盘发现，每轮结束静默保存本地快照，支持并行隔离副本（Git Worktree）一键合入、干净工作区最近快照差异兜底以及大体积 3D 二进制自动 `.gitignore`。
- **免命令行一键运行、零 Cron 定时与内置运行环境**：自动识别 Node / Python / 静态网页 / Blender 工程并支持实时日志与 `SIGTERM` 优雅停止；项目页提供预设频率零 Cron 定时卡片；设置页集中检测并支持 `brew` / `winget` 一键安装 `Node.js`、`Python 3`、`uv / uvx`、`Git`、`Blender 3D`。
- **真实 MCP 运行时与多模态 3D 预览**：接入外部 `stdio` / `http` / `sse` MCP 网关聚合与向导式配置，打通应用 ⇄ 插件 ⇄ 技能 ⇄ MCP 双向关联；右侧检查器原生支持图片与 Three.js `.glb` 3D 交互预览。
- **CLI / ACP 稳定性与测试对齐**：`ToolLoopDetector` 去重、纯对话空沙箱隔离、Magpie 路由优先、提示词防误触发定时卡片、密钥占位符清理以及 `MarketplaceControllerTest`（14 插件）对齐。

## v0.2.1 — 2026-12-24

完整记录：[docs/releases/zh-CN/0.2.1.md](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.2.1.md) · [English](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.2.1.md)

- **双栏模型选择器、推理强度与交付物卡片**：新增可搜索双栏模型选择器（就绪 CLI 优先）与直达推理强度条；支持沙箱化 HTML 实时预览、Markdown / HTML / PDF 交付物导出、侧栏结果摘要及轮次后下一步建议条。
- **主动式技能、MCP 演练场与市场闭环**：新增常驻能力浮层、`SKILL.md` 导入/编辑与 MCP 工具在线演练场；升级插件与智能体市场详情页（8 大角色包、一键安装插件与开场提示词直聊）。
- **会话内并行小队与规范命名**：对话内一键启动双角色并行小队并自动综合结论；MCP 工具统一重命名为 `team_*` 与 `plugin_*`，主路由升级为 `/teams`（兼容 `/orca`）。
- **伙伴工作室与历史回溯**：原地创建伙伴与协作群弹窗（本地 AI 一句话生成、NFKC 查重、Markdown 预览导入），新增伙伴主会话自动续聊、专属历史记录弹窗、实时回退模型、插件绑定、删除确认弹窗与置顶开关。
- **群聊实时过程与执行链路加固**：新增群聊实时发言过程卡片（脉冲头像、递增耗时、工具与思考状态）、统一文案的「仅 @ 回复」提示条；修复空话题伙伴身份丢失、`主线` 高亮误判、`@` 真实头像与自动滚动；补齐新建队列迁移、中止留存、`已停止` 徽章与真正取消 CLI 子进程。
- **低分辨率桌面布局适配**：全面优化 `1024px–1279px`（侧栏展开）下的群聊三栏、7 个主从双栏工作区、卡片网格及紧凑标签栏，消除文字竖排与标签裁切。

## v0.2.0 — 2026-12-22

完整记录：[docs/releases/zh-CN/0.2.0.md](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.2.0.md) · [English](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.2.0.md)

- **30 款本机 CLI 与四协议多模态桥接**：本机对端扩展至 30 个编程 CLI（16 款支持 ACP 暖连接），新增跨架构损坏 shim 过滤、原生系统指令路由和批量只读测活。Rust `llm-bridge` 支持 OpenAI Chat、OpenAI Responses、Anthropic 与 Gemini 之间的图片双向转换。
- **代码审查、Diff 与对话体验打磨**：新增并排 / 统一 Git Diff 视图、文件筛选与浅深语义配色、超长代码块自动折叠与终端回填、扁平化工具调用摘要、回滚预览确认弹窗、多行 LaTeX 公式渲染、真实上下文占比环以及消息级模型归属。
- **专业版 Arena 对比**：新增快捷对阵预设、左右互换、完整盲测模式、行级差异筛选、指标摘要条、平局记录与 W-L-T 排行榜以及 Markdown 报告导出。
- **8 大 IM 平台与可视化自动化**：补齐飞书/Lark、钉钉、企业微信、个人微信（iLink）、Slack、Telegram、Discord、iMessage（macOS 本地）官方品牌图标；新增可视化 Cron 构建器、脚本模式执行与全局历史时间线。
- **签名桌面自动更新**：集成 Tauri v2 Ed25519 验签自动更新，支持 GitHub 主源与 Gitee 镜像清单回退，并在五种语言下提供「设置 → 桌面更新」面板。
- **企业控制平面加固**：新增 `401` 自动续签 `refreshToken`、多租户 RBAC 守卫、Flyway V6/V7 持久化表（治理策略、组织共享记忆、审批卡、离线算力任务、服务端汇总 ROI 台账）、带鉴权 SSE 实时同步、IM 审批通知投递以及异步 SSH / 云沙箱执行。

## v0.1.0 — 2026-12-20

完整记录：[docs/releases/zh-CN/0.1.0.md](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.1.0.md) · [English](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.1.0.md)

- **双平面工作台**：首个正式版本，组合本地 Rust 执行平面（`:8081–:8084`）、可选 Java 21 控制平面、React 19 界面与 Tauri v2 桌面壳。
- **个人免 Java 模式**：单二进制启动器托管预构建 Web 界面与四个本地 Rust 服务，支持自动打开浏览器与自定义端口注入。
- **15 款初始 CLI 与 Arena 对比**：内置本机工具发现、并排对比 PK、共识辩论、SQLite FTS5 本地记忆、交互式 Git Diff 审查、并行会话后台流式输出与五语界面。
- **本地持久化 Cron 调度**：由 Rust 驱动的 `~/.mateone/schedules.json` 调度器，支持标准 5 字段 Cron 规则、有界并发、执行记录保留与连续失败休眠。
- **签名桌面安装包**：提供 Developer ID 签名并经 Apple 公证的 macOS（Apple Silicon 与 Intel）安装包、Windows x64 NSIS 安装器及 Linux x64 `.deb` / `.rpm` 安装包。

## 升级与下载

- **从 `v0.3.2` 升级至 `v0.3.3`**：完全兼容 `~/.mateone/` 本地数据；首次同步自动初始化 `~/.mateone/vault/` 知识库并保留既有 SQLite 记忆，`:8084/mcp` 工具总量扩展至 **`89` 个**。
- **从 `v0.3.0` 升级至 `v0.3.1`**：桌面端 Bundle ID 与 `~/.mateone/` 本地数据保持兼容；macOS 建议通过同证书签名包升级以保留辅助功能与录屏权限（TCC），并内置 `chrome-extension/` 扩展资源。
- **从 `v0.2.x` 升级至 `v0.3.0`**：无数据库破坏性变更（沿用 Flyway V1–V7）；macOS 与 Windows 桌面端可在「设置 → 桌面更新」一键完成 Ed25519 签名校验的应用内自动更新（GitHub 主源 + Gitee 镜像回退）。
- **从 `v0.1.0` 升级至 `v0.2.x`**：由于 `v0.1.0` 未内置自动更新器，请直接下载并覆盖安装一次最新安装包，应用标识与 `~/.mateone/` 本地数据会完整保留。
- **安装包与校验和**：查看[桌面应用指南](../start/quickstart.md)了解系统要求、Gatekeeper 校验与双源镜像说明。
- **源码与团队部署**：参考[安装启动指南](../start/quickstart.md)体验免 Java 本地模式或 Docker Compose 团队部署。
- **打包与发布流程**：阅读[桌面打包指南](architecture-dev.md)了解签名、公证与双远端发布脚本。
