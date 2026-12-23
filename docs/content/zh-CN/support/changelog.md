# 更新日志

这里汇总 MateOne 正式版本的重点更新与升级说明。如需查看完整变更记录或下载安装包，请访问 [GitHub Releases](https://github.com/mateaix/mateone/releases)、[Gitee Releases](https://gitee.com/mateos/mateone/releases) 或仓库根目录的 [CHANGELOG.md](https://github.com/mateaix/mateone/blob/main/CHANGELOG.md)。

## v0.2.0 — 2026-12-22

- **30 款本机 CLI 与四协议多模态桥接**：本机对端扩展至 30 个编程 CLI（16 款支持 ACP 暖连接），新增跨架构损坏 shim 过滤、原生系统指令路由和批量只读测活。Rust `llm-bridge` 支持 OpenAI Chat、OpenAI Responses、Anthropic 与 Gemini 之间的图片双向转换。
- **代码审查、Diff 与对话体验打磨**：新增并排 / 统一 Git Diff 视图、文件筛选与浅深语义配色、超长代码块自动折叠与终端回填、扁平化工具调用摘要、回滚预览确认弹窗、多行 LaTeX 公式渲染、真实上下文占比环以及消息级模型归属。
- **专业版 Arena 对比**：新增快捷对阵预设、左右互换、全链路盲测模式、行级差异筛选、指标摘要条、平局记录与 W-L-T 排行榜以及 Markdown 报告导出。
- **8 大 IM 平台与可视化自动化**：补齐飞书/Lark、钉钉、企业微信、个人微信（iLink）、Slack、Telegram、Discord、iMessage（macOS 本地）官方品牌图标；新增可视化 Cron 构建器、脚本模式执行与全局历史时间线。
- **签名桌面自动更新**：集成 Tauri v2 Ed25519 验签自动更新，支持 GitHub 主源与 Gitee 镜像清单回退，并在五种语言下提供「设置 → 桌面更新」面板。
- **企业控制平面加固**：新增 `401` 自动续签 `refreshToken`、多租户 RBAC 守卫、Flyway V6/V7 持久化表（治理策略、组织共享记忆、审批卡、离线算力任务、服务端汇总 ROI 台账）、带鉴权 SSE 实时同步、IM 审批通知投递以及异步 SSH / 云沙箱执行。

## v0.1.0 — 2026-12-20

- **双平面工作台**：首个正式版本，组合本地 Rust 执行平面（`:8081–:8084`）、可选 Java 21 控制平面、React 19 界面与 Tauri v2 桌面壳。
- **个人免 Java 模式**：单二进制启动器托管预构建 Web 界面与四个本地 Rust 服务，支持自动打开浏览器与自定义端口注入。
- **15 款初始 CLI 与 Arena 对比**：内置本机工具发现、并排对比 PK、共识辩论、SQLite FTS5 本地记忆、交互式 Git Diff 审查、并行会话后台流式输出与五语界面。
- **本地持久化 Cron 调度**：由 Rust 驱动的 `~/.mateone/schedules.json` 调度器，支持标准 5 字段 Cron 规则、有界并发、执行记录保留与连续失败休眠。
- **签名桌面安装包**：提供 Developer ID 签名并经 Apple 公证的 macOS（Apple Silicon 与 Intel）安装包、Windows x64 NSIS 安装器及 Linux x64 `.deb` / `.rpm` 安装包。

## 升级与下载

- **从 `v0.1.0` 升级至 `v0.2.0`**：由于 `v0.1.0` 未内置自动更新器，请直接下载并覆盖安装一次 `v0.2.0` 安装包，应用标识与 `~/.mateone/` 本地数据会完整保留。从 **`v0.2.0`** 起，可通过「设置 → 桌面更新」一键检查并完成验签自动升级。
- **安装包与校验和**：查看[桌面应用指南](../start/desktop.md)了解系统要求、Gatekeeper 校验与双源镜像说明。
- **源码与团队部署**：参考[安装启动指南](../start/install.md)体验免 Java 本地模式或 Docker Compose 团队部署。
- **打包与发布流程**：阅读[桌面打包指南](../engineering/packaging.md)了解签名、公证与双远端发布脚本。
