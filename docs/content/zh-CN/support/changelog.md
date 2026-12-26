# 更新日志

这里汇总 MateOne 正式版本的重点更新与升级说明。如需查看完整变更记录或下载安装包，请访问 [GitHub Releases](https://github.com/mateaix/mateone/releases)、[Gitee Releases](https://gitee.com/mateos/mateone/releases) 或仓库根目录的 [CHANGELOG.md](https://github.com/mateaix/mateone/blob/main/CHANGELOG.md)。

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
- **专业版 Arena 对比**：新增快捷对阵预设、左右互换、全链路盲测模式、行级差异筛选、指标摘要条、平局记录与 W-L-T 排行榜以及 Markdown 报告导出。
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

- **从 `v0.2.x` 升级至 `v0.3.0`**：无数据库破坏性变更（沿用 Flyway V1–V7）；macOS 与 Windows 桌面端可在「设置 → 桌面更新」一键完成 Ed25519 签名校验的应用内自动更新（GitHub 主源 + Gitee 镜像回退）。
- **从 `v0.1.0` 升级至 `v0.2.x`**：由于 `v0.1.0` 未内置自动更新器，请直接下载并覆盖安装一次最新安装包，应用标识与 `~/.mateone/` 本地数据会完整保留。
- **安装包与校验和**：查看[桌面应用指南](../start/desktop.md)了解系统要求、Gatekeeper 校验与双源镜像说明。
- **源码与团队部署**：参考[安装启动指南](../start/install.md)体验免 Java 本地模式或 Docker Compose 团队部署。
- **打包与发布流程**：阅读[桌面打包指南](../engineering/packaging.md)了解签名、公证与双远端发布脚本。
