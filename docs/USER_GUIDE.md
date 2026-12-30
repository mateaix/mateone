# MateOne 工作台速查

先看[产品介绍](content/zh-CN/start/product.md)，再跟着[初次使用](content/zh-CN/start/quickstart.md)走一遍完整任务，也可以按[文档站启动说明](README.md)在本地打开可搜索的文档站点。

[工具选型](content/zh-CN/start/product.md)对比了 Orca、T3 Code、AionUi、cmux、Happy 与 MateOne 管理多个本机 CLI 的方式；已有 Magpie 模型和路由组可以[直接接入](content/zh-CN/models/supported-clis.md)。

想系统提升 AI 编程效率与代码质量，可直接按这 **13 篇实战攻略**逐篇练习：[四段式提示词](content/zh-CN/playbooks/prompt-engineering.md) · [先规划再编码](content/zh-CN/playbooks/plan-before-code.md) · [上下文与记忆](content/zh-CN/playbooks/context-and-memory.md) · [并行 Worktree](content/zh-CN/playbooks/parallel-worktrees.md) · [盲测方案评审](content/zh-CN/playbooks/arena-design-review.md) · [对抗式 Review](content/zh-CN/playbooks/adversarial-review.md) · [证据排障与 TDD](content/zh-CN/playbooks/tdd-bug-hunting.md) · [多角色分工交接](content/zh-CN/playbooks/multi-agent-handoff.md) · [技能复利沉淀](content/zh-CN/playbooks/skill-compounding.md) · [存量安全重构](content/zh-CN/playbooks/legacy-refactoring.md) · [SSH 运维审查](content/zh-CN/playbooks/ssh-adversarial-ops.md) · [浏览器与桌面操控](content/zh-CN/playbooks/browser-computer-automation.md) · [自动化工程巡检](content/zh-CN/playbooks/scheduled-engineering-audits.md)。

按岗位查找「少装工具、直接干活」的具体场景，看这 **13 篇角色实战指南**：
- **开发人员**：[免装六大工具](content/zh-CN/scenarios/dev-all-in-one-workspace.md) · [免装 SSH 连服务器](content/zh-CN/scenarios/dev-zero-ssh-client-ops.md) · [免装数据库查与审](content/zh-CN/scenarios/dev-zero-db-client-sql.md) · [免装接口与工具箱](content/zh-CN/scenarios/dev-zero-api-client-toolkit.md) · [免重型 IDE 审代码](content/zh-CN/scenarios/dev-ide-free-git-review.md)
- **产品经理**：[免画图直出原型](content/zh-CN/scenarios/pm-canvas-prototype-no-design-tool.md) · [直开发验证 MVP](content/zh-CN/scenarios/pm-from-prd-to-working-mvp.md) · [汇报 PPT 与 3D 展示](content/zh-CN/scenarios/pm-visual-slides-and-3d-showcase.md)
- **测试工程师**：[直写自动化脚本](content/zh-CN/scenarios/qa-script-and-api-regression.md) · [直连 SSH 查日志](content/zh-CN/scenarios/qa-ssh-logs-and-bug-triage.md) · [HAR 对比与 PRD 验收](content/zh-CN/scenarios/qa-har-diff-and-prd-acceptance.md)
- **协同与远程**：[线上故障 15 分钟闭环](content/zh-CN/scenarios/team-incident-warroom-closed-loop.md) · [多设备远程与自治循环](content/zh-CN/scenarios/solo-engineer-remote-workstation.md)

## 常用入口

| 想做什么 | 入口 | 第一步 |
| --- | --- | --- |
| 直接用场景应用 | `/apps` | 选一个应用点「一键使用」，或输入 `/app` 对话新建。 |
| 按项目管目录 | `/projects`（默认在「更多」内） | 给独立事项建专属目录，后台自动做本地 Git 快照和回滚。 |
| 审阅代码与提交 Git | `/git`（兼容 `/code`，默认在「更多」内） | 免 IDE 完成待提交管理、拓扑图、多标签代码阅读与 PR 评审，支持桌面右键打开。 |
| 连接与巡检多数据库 | `/database`（默认在「更多」内） | 零 OpenSSL 接入 7 类数据库，多 Tab SQL、ER 图与三层安全审计（7 个 `db_*` MCP 工具）。 |
| 调试接口与验收测试 | `/api-studio`（默认在「更多」内） | HTTP 断言、cURL/OpenAPI 导入、HAR 对比、PRD 验收清单（AC）拆解。 |
| 极客离线工具箱 | `⌘K` → 极客离线工具箱 | JWT、Cron、JSON Diff、正则、编解码/时间戳与本机端口，支持右工作台内嵌全屏。 |
| 管理与预览产物 | `/artifacts`（默认在「更多」内） | 集中发布 HTML / 3D PBR 产物、对比版本并添加空间评论锚点。 |
| 向模型提问 | `/chat` | 选一个模型，输入问题；想对比两家回答，先打开「对比 PK」。 |
| 找回之前的任务 | `/inbox` | 按「待你确认 / 处理中 / 全部」筛选会话，查看未读结果。 |
| 设置常用角色 | `/bots` | 新建伙伴，写清职责分工和默认使用的模型或本机 CLI。 |
| [让多个智能体分工](content/zh-CN/workspace/automation-and-goals.md) | 伙伴与群聊 / `/teams`（兼容 `/orca`） | 优先通过伙伴与群聊或对话内小队协同，独立旧团队页已收束精简。 |
| 触发嵌入式确定性工作流 | `/workflow`（融入应用与插件） | 在应用、插件或对话中按需调用纯 Rust 确定性工作流。 |
| 周期性自动跑任务 | `/scheduler` | 选好 Cron 周期并手动试跑一次，确认输出符合预期（个人模式后台也照常执行）。 |
| 追踪会话目标与里程碑 | `/goal`（对话斜杠命令） | 在对话内绑定可验证里程碑，支持失败退避恢复、安全网与总结卡。 |
| 跟踪合并请求 | `/prs` | 关联目标仓库，集中处理待审查事项。 |
| 查找扩展能力 | `/skills` | 看清技能说明和需要的权限，再决定是否启用。 |
| 添加模型或本机 CLI | `/models` | 扫一遍本机已有工具，或填写供应商地址和密钥测通连接。 |
| 保存项目约定 | `/memory` | 记一条团队规矩或排坑笔记，下次用 `@` 直接带进对话。 |
| 连接消息平台 | `/im` | 选中飞书、钉钉、企微或 Slack 等平台，按提示填配置。 |
| 运维远程主机 | `/ssh` | 自动同步本机 `~/.ssh/config` 或添加主机，打开多标签 WebGL 终端、SFTP 上传与对抗性审查。 |
| 连接其他设备与远程回家 | `/devices` | 管理设备配对、单端口家庭远程网关、Wake-on-LAN（WOL）唤醒与远程终端。 |
| 管理成员权限 | `/admin` | 管理员查看成员账号、配额和共享策略。 |
| 调整语言、主题或运行模式 | `/settings` | 切换中/英/日/西/韩界面，或确认纯本地 / 混合 / 远程连接。 |

## 应用频道能干什么

`/apps` 把常用提示词、流程和工具打成包，点开即用，也能装到伙伴上：

- **11 个内置应用**：短视频创作、产品经理、项目经理、全栈开发、质量测试、销售增长、财务分析、专业文档、Excel 表格分析、PPT 演示设计、Blender 3D 创作。
- **3 套组合**：产品上线一条龙、方案汇报套装、经营复盘分析。
- **自定义应用**：在对话里输入 `/app`，说出需求即可生成带 3D 图标的应用卡（32 款图标、10 种配色），保存后复用。
- **本地持久化不丢**：自定义应用、保存组合、配色及最近使用记录会自动落盘至 `~/.mateone/apps-state.json`（含删除墓碑与关页防丢），清缓存或切换 Web / 桌面端不会丢失，已删除项也不会复活。
- **真实内置技能与 86 个本地 MCP 工具**：应用已绑定真实技能与本机 `:8084/mcp` 工具（含 `memory_*`、`project_*`、`doc_*`、`team_*`、`plugin_*`、`ssh_*`、`browser_*`、`computer_*`、`android_*`、`artifact_*`、`db_*`），在应用详情里展开即可看到工具状态。

没绑目录（`纯对话`）时，CLI 自动在空目录 `~/.mateone/pure-chat-sandbox` 里跑，不扫仓库、不乱写盘，结果直接贴在对话里。绑定 `/projects` 目录后，才启用文件读写、Diff 和版本回滚。

### 实测场景与耗时

基于 `Kimi Code CLI`（Bridge `codex/gpt-6.2-sol`）及 `Codex CLI` 原生对照实测：

| 场景 | 产出 | 耗时（首字 / 总计） | 说明 |
| --- | --- | :---: | --- |
| 产品经理（第 1 轮） | PRD（目标、非目标、流程、验收表） | `~8s / 24–30s` | 不扫库，可直接导出 MD/HTML/PDF |
| 产品经理（第 2 轮） | 单文件交互 HTML 原型 | `~2.5s / 38–87s` | 接着上文 PRD 生成，聊天内直接预览 |
| PPT 演示设计（2 轮） | 6 页大纲 → 可翻页 HTML 幻灯片 | `4.2s / 10.5s` → `2.0s / 38.4s` | 不写盘，生成 `6.0 KB` 演示稿 |
| Excel 表格分析（2 轮） | `SUMIFS` 公式与空值/报错处理 | `4.4s / 15.2s` → `1.5s / 4.1s` | 续接直接改公式 |
| 短视频创作 | 45 秒口播稿、分镜表、封面标题 | `2.4s / 8.9s` | 0 工具调用 |
| 财务分析 | 12 个月盈亏平衡表与保本客户数 | `6.9s / 21.5s` | 写明口径与假设 |
| 全栈开发（绑目录） | `15.5 KB dashboard.html` + `README.md` | `3.3s / 155s` | 长 `Write` 正常完成，无误中断 |
| 项目经理（2 轮） | 4 周官网 WBS/风险表 → 会议纪要提取决策/行动项 | `4.0s / 15.4s` → `3.5s / 9.4s` | 续聊直接整理杂乱纪要 |
| 质量测试 | CSV/Excel 导出测试矩阵（含边界/权限/P0） | `4.5s / 29.0s` | 0 工具调用 |
| 销售增长（2 轮） | 开发信 + 微信跟进 → 嫌贵 20% 三种应答 | `2.7s / 8.2s` → `1.5s / 5.3s` | 续聊直接给出应答话术 |
| 专业文档 | 线上故障分级与升级 SOP（P0–P3、SLA、角色表） | `2.6s / 19.8s` | 直接输出常规 Markdown（不再包代码围栏） |
| 经营复盘分析组合 | 四季毛利率异常分析 + Excel 校验公式 + 4 页汇报摘要 | `6.3s / 28.9s` | 浏览器端 `17.3s`，胶囊显示组合名 |
| `/app` 自定义应用 | 对话生成 3D「合同风险审查」草稿卡 | `4.8s / 18.0s` | 聊天内直接渲染 3D 应用卡 |
| 全栈开发 + 质量测试（绑 Git 仓库） | 定位 bug、最小修复并通过 `node --test` | `3.2s / 27.7s` | 产出 `turn_change_set`，未改测试文件 |
| Codex CLI（原生） | 纯对话问答 | `6.0s / 6.7s` | 同走空沙箱，0 工具调用 |

精选组合在输入框胶囊里直接显示组合名（如 `经营复盘分析`），悬停可查看成员应用和说明。报错排查和已知问题见 [本机 CLI 与本地桥接说明](CLI_AND_BRIDGE.md#六已知坑与稳定性处理)。

## 项目管理、自动快照与隔离副本

- **自动建目录与本地保护**：在 `/projects` 新建项目时自动创建专属目录、生成需求/简报骨架并初始化本地 Git（不连远程、不上传），同时自动加入信任目录，不再弹出二次信任确认。
- **磁盘自动发现与任务落盘**：启动或打开 `/projects` 会自动扫描 `~/MateOneProjects/*/.mateone/project/manifest.json`，清缓存或跨 Web / 桌面端自动恢复已有项目；项目任务清单与绑定伙伴也会同步写回 `manifest.json`。
- **已删隔离副本自动回退**：重开指向已合入或已删除隔离副本的旧会话时，自动回退到父项目主目录（不再报 `500` 或误退回纯对话）。
- **自动静默快照与安全恢复**：托管项目每轮改动结束后自动保存本地快照（顶栏项目胶囊闪现提示）。点顶栏胶囊或 `/projects`「版本历史」查看改动并安全恢复，恢复前会自动先备份当前状态。
- **并行隔离副本**：在 `/projects` 的「隔离副本」页签或底部目录浮层的「并行隔离副本」里新建副本。进入副本后，顶栏项目胶囊保留并显示「隔离副本」徽标；改动与快照只落在当前副本分支，不污染主项目。满意后可在顶栏弹窗或 `/projects` 一键「合入主项目」，合入后自动清理副本并切回主项目。
- **查看改动与干净工作区兜底**：点消息下方改动卡片的「查看改动」，直接在右侧抽屉展示本轮改动（卡片展开项已统一为「撤销」，与「撤销本轮」一致）。托管项目因自动快照导致实时工作区干净时，右侧会自动展示最近一次本地快照（含合并提交）的改动，并提供「查看全部版本」按钮。
- **一键启动项目（不用开命令行）**：项目概览与检查器终端顶部自动识别 Node.js / Python / 静态网页 / `.blend` 工程，支持一键启动、打开页面、看实时日志与优雅停止（`SIGTERM` 清理锁文件）；缺依赖时就地「一键安装」。
- **项目内零 Cron 定时自动运行**：在项目「概览与任务」页的「定时自动运行」卡片选择预设频率（`每天 08:30`、`每天 09:00`、`工作日 09:00`、`每小时`）并自动建议命令，支持立即运行、暂停/恢复与跳转「管理全部」，不暴露 Cron 表达式。
- **内置运行环境检测与一键补齐**：在「设置 → 通用与外观 → 内置运行环境」集中查看 `Node.js`、`Python 3`、`uv / uvx`、`Git`、`Blender 3D` 版本与路径，缺项支持 `brew` / `winget` 一键安装或跳转官方下载。

## Blender 3D 创作与 MCP 接入

- **两种协同路径**：从零构建建筑群、导出 `.blend`/`.glb` 与批量出图时走**无头 Blender CLI**；在打开的 Blender 窗口里边看边改时，在「技能与插件 → MCP 工具」搜索并接入内置 **Blender 3D 建模 MCP**（`uvx blender-mcp`，配合 Blender 侧栏 `9876` 端口服务）。
- **场景应用一键开跑**：应用频道内置 **Blender 3D 创作**（绑定 `blender-3d-studio` 技能），按「坐标规划（`PLAN.md` + `scene_spec.json`）→ 模块化 `src/*.py` → 导出 `.blend`/`.glb` 与多视角 `.png` → 看图审片精修」4 阶段交付。
- **右侧直看渲染图与交互 3D 模型**：文件面板原生支持 `.png`/`.jpg`/`.webp` 图片预览、`.glb`/`.gltf`/`.obj` Three.js 交互旋转（网格/线框/重置视角），以及 `.blend` 等大文件卡片的「用系统应用打开 / 在访达中显示」。托管项目默认 `.gitignore` 自动排除 `*.blend`/`*.glb` 等重资产，不拖慢本地 Git 快照。
- 完整图文教程与圆明园实测成品见 [Blender 3D 建模与 MCP 接入教程](content/zh-CN/workspace/blender-mcp.md)。

## SSH 运维工作台与远程回家连接

- **SSH 工作台（`/ssh`）**：纯 Rust 驱动（零 C 依赖），自动读取本机 `~/.ssh/config`，支持系统钥匙串与 SSH Agent 认证、JumpHost 多跳、端口转发与主机指纹重置。
- **多标签终端与双栏 SFTP**：`xterm.js` WebGL 终端支持多标签/分屏、断线重连与录制回放；右侧 SFTP 支持目录浏览、拖拽上传、在线编辑（自动处理 LF/CRLF）与 AI 写脚本一键下发。
- **高危拦截与对抗性审查**：AI 调用 `ssh_*`（13 个 MCP 工具）执行修改或高危命令时自动触发风险审查卡片，展示风险等级、影响面与 Diff，经人工放行后才会执行（支持对话内直接审批与 TOCTOU 校验）。
- **家庭远程网关（`/devices`）**：把 MateOne 放在家中电脑并开启远程访问后，可通过单端口网关、配对解锁门禁与 SSH 节点密钥从外网访问工作台与交互终端，并支持 Wake-on-LAN（WOL）唤醒与流量监控；压测记录见 [远程连接压测报告](performance/REMOTE_ACCESS_STRESS_TEST.md)。

## 浏览器操作、桌面操控与直连模型工具调用

- **浏览器自动化（`设置 → 自动操作`）**：桌面端已内置 `chrome-extension/` MV3 扩展包（可一键下载 ZIP 或打开目录，输入 6 位配对码连接 Chrome/Edge）。支持三目标统一路由（`我的浏览器` / `隔离浏览器` / `侧边栏浏览器`）；当默认处于侧边栏模式或扩展未连接时，自动回退至内置隔离 Chrome，并自动补全裸域名（如 `baidu.com` → `https://baidu.com`）。
- **桌面操控（Computer Use）与 Android ADB**：覆盖 macOS / Windows / Linux 三端 13 项原生驱动，默认关闭且内置宿主窗口防误触、危险热键拦截、密码框拒填与暂停开关；在 macOS 上授予「辅助功能」和「屏幕录制」权限后，支持按中英文常用名可见启动应用（如「计算器」→ `Calculator`）、查看窗口/AX 元素并执行键鼠操作。
- **直连模型工具调用**：除了本机 CLI，云端模型（如 `DeepSeek Flash`）、本地模型及自定义 BYOK 供应商现也已接入统一本地 MCP 工具循环，启用相应开关后即可直接在对话中调用浏览器、桌面操控与 Android 工具并展示调用卡片。

## 代码与 Git 工作台（免 IDE，纯 Rust 驱动）

`/git`（兼容 `/code`，默认收纳在左侧「更多」菜单以给任务列表留足空间）基于纯 Rust `mateone-git-studio` 驱动，支持在工作台内闭环完成代码阅读与 Git 协作：

- **待提交（`⌘1`）**：虚拟化变更列表（轻松承载 `orca` 级大仓库数千改动）、Split / Unified 双栏 Diff、Hunk 级暂存/撤销、AI 自动草拟提交说明与一键发起 Diff 审查；文件行支持**右键菜单**（在阅读器中打开、暂存/取消暂存、放弃变更、删除文件、添加到 `.gitignore`、复制相对/完整路径、在文件管理器中显示），删除与放弃均有二次确认且自动处理已暂存索引。
- **提交历史（`⌘2`）**：彩色 SVG 提交拓扑图，默认仅查当前 `HEAD` 分支保证大仓秒开，支持按分支/作者/路径筛选、Cherry-pick、Revert 及一键在阅读器打开改动文件。
- **代码阅读（`⌘3`）**：懒加载目录树与 O(1) 状态徽标、GPU 虚拟化多标签阅读器（按需 Blame 追溯、快速打开 `⌘P`、全文搜索 `⌘⇧F`、文件内查找 `⌘F`、符号大纲 `⌘⇧O`、行内编辑保存 `⌘S`）。标签栏支持**右键菜单**（关闭、关闭其他、关闭左侧、关闭右侧、全部关闭、复制路径、文件历史、在文件管理器中显示）及鼠标中键关闭；默认最多常驻 `8` 个非脏标签正文/Blame 以控制内存，切回自动重载。
- **PR 工作台（`⌘4`）**：与代码阅读整合在同一工作台，纯 Rust 直连 GitHub / GitLab / Gitee 完成 PR 列表、详情、Diff、评论、创建、合并与一键检出分支；对话里的代码块与 PR 链接可直接点击跳转。
- **提交与外部改动自动刷新**：执行提交、暂存、推送、拉取、切换分支、保存文件后立即失效 Rust 缓存并联动刷新提交图、目录树状态标记与 PR 上下文；在外部终端/IDE 提交后切回窗口或切换子页签时，按状态指纹自动静默同步，无闪烁。

## 权限模式与自动审批

输入框左下角提供 4 档权限模式，统一贯通本机 CLI、ACP 与 MCP 工具调用链路：

- **默认权限（`default`）**：修改文件与执行敏感命令前通过 `TurnPermissionCard` 由你审批。
- **自动审批（`auto`）**：常规工作区内编辑直通，其余操作经 Rust `auto_reviewer` 分类器（走本机 `:8081` 环回守卫桥接）自动判断，涉敏感路径或越界操作自动升级回人工确认。
- **完全访问（`bypassPermissions`）**：常规操作直接放行，适合受信任的隔离仓库或沙箱环境。
- **规划模式（`plan`）**：只读分析并先输出方案，确认后再切换执行。

## Artifacts 工作室、护眼绿主题与导出打印

- **Artifacts 与 3D 工作室（`/artifacts`）**：基于纯 Rust `mateone-artifact-engine` 与隔离运行域 `/a/{ref}/`，支持版本 Diff/回滚、HTML/ZIP 导出、11 个 `artifact_*` MCP 工具，以及 Three.js PBR 3D Blender 场景与空间评论锚点（桌面端支持原生 `open_external_url` 打开）。
- **护眼绿主题与阅读字号**：顶栏外观浮层新增「护眼绿」主题配色，支持在浅色 / 护眼绿 / 深色间一键切换；对话字号（`90%–125%`）现已直接作用于 Markdown 正文、标题、表格与代码块。
- **CJK 感知智能表格与全屏查看**：对话和代码阅读器中的 Markdown 表格基于中英文宽字符及行内芯片动态计算列宽，避免右侧长文挤扁左侧标题列；宽表提供左右滚动渐隐提示、全屏弹窗阅读与自动复位 TSV 复制。
- **完整 HTML 导出、原生打印与二进制交付物**：导出 HTML 完整支持 GFM Markdown（`h1`–`h6`、相对路径文件链接芯片、行内代码保护、删除线、嵌套/任务列表、对齐表格与长路径自动折行防溢出）；桌面端打印 / PDF 改用顶层 `#mo-print-sheet` 打印视图 + Tauri 原生 `desktop_print_webview`；检查器支持直接预览/下载 Office/PPTX 等二进制交付物并自动解码百分号编码的中文文件路径。

## v0.3.3 核心升级速览

- **Obsidian 兼容本地 Knowledge Vault（`~/.mateone/vault/`）**：双向 Markdown + `[[wikilink]]` 知识图谱（覆盖 `ssh_host`、`database`、`repo_module`、`runbook`、`incident`），写入前 DLP 脱敏，混合检索（BM25 + Semantic + PPR + ACT-R + MMR），低风险字段自动演化、冲突入 `inbox/`；新增 `memory_evolve`、`memory_feedback`、`memory_vault_sync` 三个 MCP 工具（`:8084/mcp` 总计 **`89` 个**）。
- **原生 macOS Computer Use 千倍提速与结构化 MCP 摘要**：桌面窗口与 AX 检查全面切换至 CoreGraphics / ApplicationServices 原生 FFI（`computer_list_windows` `20,000 ms` → `21.3 ms`，`computer_get_window_state` → `15.5 ms`），43 个自动化 MCP 工具统一返回结构化 JSON 摘要。
- **SSH 运维重构、全屏双栏 SFTP 与 7 项主机监控升级**：改为「选主机后再展子菜单」两层渐进披露；SFTP 100% 全宽双栏配可折叠共享底栏终端（`Ctrl+\`` 不中断 PTY）；多终端默认单栏标签切换（≥2 标签开放分屏）；主机监控补齐顶部去重、虚拟挂载过滤、容器交互式日志/AI 排查、OS 智能日志预设、服务 `Start`、探针循环修复与一键连接。
- **代码与 Git、多数据库与 API Studio 打磨**：代码阅读新增类 IDEA 全局模糊搜索（`Shift+Shift`）、右键复制路径/行号与划词 AI 浮条；大仓 Worktree 默认折叠（>4 个）配 180 行 Diff 窗口化与 `status` 预热去重（直达 `preferredFilePath`）；接口与测试补齐默认 `User-Agent`、`gzip`/`deflate` 自动解压、Chrome cURL、彩色 JSON 折叠搜索与响应划词分析。
- **`UiWorkbenchShell` 与 Quiet Mineral & Ink 五套主题**：统一全宽工作台顶栏组件；五套主题（浅色、深色、护眼绿、Midnight OLED、高对比暗色）全面落地低饱和矿物色与语义芯片令牌，清除浅色模式低对比度 `#38bdf8` 并同步更新五语 Diátaxis 文档站（236 页）。

## v0.3.2 新增核心工作台速览

- **多数据库工作台与三层安全审计（`/database`）**：零 OpenSSL 支持 PostgreSQL、MySQL、SQLite、ClickHouse、Redis、MSSQL 与 MongoDB；支持连接串自动识别、多 Tab SQL 编辑器、虚拟化结果网格、交互式 SVG ER 图、数据源巡检以及 AST 守卫 / 防绕过脱敏 / TOCTOU 审批 / SHA-256 哈希链审计。图文教程见 [多数据库工作台](content/zh-CN/workspace/workbench-tools.md)。
- **接口与测试（`/api-studio`）、容器/K8s 与统一日志（`/ssh`）**：内置纯 Rust HTTP 发送器（`{{var}}`、4 类断言、cURL/OpenAPI 导入）、HAR 抓包对比与 PRD 验收清单（AC）；SSH 运维新增「容器与 K8s」和「统一日志」（TraceID 检索、AI 归因报错）。图文教程见 [接口与工具箱](content/zh-CN/workspace/workbench-tools.md)。
- **⌘K 极客离线工具箱**：零侧边栏占位，集成 JWT 解析、Cron 预览、JSON Diff、正则测试、编解码/时间戳与本机监听端口；支持拖拽、最小化悬浮胶囊以及右侧工作台内嵌全屏。
- **操作系统右键直达、强退自动续跑与 Codex 预热**：桌面端注册 14 组源码、Markdown 与文件夹关联，支持右键「打开方式 → MateOne」直达代码阅读器；应用强制结束重启后自动续跑未完成任务；Codex CLI 新增 `600s` TTL `app-server` 预热池、实时状态条与滚动命令输出尾部。图文教程见 [代码与 Git](content/zh-CN/workspace/diff-review.md) 与 [产物与设备](content/zh-CN/workspace/automation-and-goals.md)。

![MateOne 代码与 Git 工作台](public/tutorials/v032/mateone-v032-git-studio.png)

![MateOne 数据库工作台](public/tutorials/v032/mateone-v032-database.png)

![MateOne 接口与测试工作台](public/tutorials/v032/mateone-v032-api-studio.png)

## 写代码和日常协作时常用的几件事

- **`@伙伴` 直接干活或双人对比**：在输入框打 `@` 选一个伙伴，它会自动按设定角色和绑定的本机 CLI 开始查问题；一次 `@` 两位伙伴，两人会在左右两栏分别作答，方便挑一个采纳。
- **多个任务并行跑，切走也不中断**：一个长任务还在生成时，可以直接切去新建会话或翻历史记录；后台跑完后，左侧任务列表会亮起未读圆点提醒。
- **趁还在输出时排队，点停止也能保留半截成果**：助手回复到一半想补充条件，直接发送就会先排队，等这一轮结束自动接着问；中途点停止，已经生成的内容和上下文会保留下来。
- **高风险操作先弹窗确认**：本机 CLI 准备改关键文件或跑危险命令时，对话里会弹出一次审批卡，由你选「允许一次 / 始终允许 / 拒绝」。
- **每轮改完单独核对与撤回**：每轮结束后会列出改过的文件和增删行数；用 `/diff` 可在右侧切换 **Split / Unified** 双模式与文件过滤并做逐行批注，对话结束后自动刷新 Diff 面板；点卡片上的「查看改动」可直接查看本轮快照改动，托管项目实时工作区干净时右侧自动显示最近一次本地快照。卡片内支持「撤销本轮」或单文件「撤销」，回溯整轮消息时弹出富信息确认框（`RewindConfirmModal`）展示受影响轮次与文件，也支持一键开并行隔离副本（Git Worktree）放手改。
- **扁平化工具卡片与智能代码块**：执行命令或工具时仅展示简洁实时状态，成功后自动折叠为一行摘要、失败保留错误详情（去除原始 JSON/Shell 包装）；代码块支持换行切换、超过 28 行自动折叠及 Shell 命令一键预填至终端；并支持上一条提问跳转胶囊与更干净的操作栏。
- **可视化自动化调度与全局历史**：`/scheduler` 提供可视化 Cron 构建器与本机脚本模式执行；删除定时任务后仍保留历史执行日志，并提供全局运行历史时间线。
- **8 大 IM 平台官方图标与审批联动**：`/im` 覆盖飞书/Lark、钉钉、企微、个人微信（iLink）、Slack、Telegram、Discord 与 iMessage（macOS 本地）八大平台并配备官方品牌图标；企业模式下高危流水线与审批决议会自动派发通知至已绑定的 IM 渠道。
- **企业策略治理、ROI 与实时同步（v0.2.0）**：管理后台新增「策略治理」Tab，支持统一发布 FinOps/DLP 基线、一键同步本机 Bridge 与组织共享记忆；高管 ROI 看板支持多席位服务端聚合；云端/SSH 算力卸载支持真实异步执行与取消；所有面板通过认证 SSE 事件流（`/api/v1/events/stream`）实时刷新。
- **双栏模型选择、交付物卡片与并行小队（v0.2.1）**：升级双栏可搜索模型选择器（就绪 CLI 优先）与输入框推理强度条；支持沙箱 HTML 实时预览、Markdown / HTML / PDF 交付物导出及轮次后下一步建议；支持会话内双角色并行小队并一键升级至 `/teams` 智能体团队。
- **伙伴工作室、群聊实时过程与执行加固（v0.2.1）**：新增原地创建伙伴/协作群弹窗、主会话自动续聊与专属历史记录弹窗；群聊展示实时发言过程卡片（计时、工具与思考状态）、文案统一的「仅 @ 回复」提示条，并支持真正取消 CLI 子进程、中止留存与持久化的 `已停止` 徽章；「新建」首轮排队自动迁移至真实会话。
- **主动式技能、MCP 演练场与低分辨率适配（v0.2.1）**：提供常驻能力浮层、`SKILL.md` 导入/编辑与 MCP 工具在线演练场（`team_*` / `plugin_*`），升级市场 8 大角色包详情与一键雇佣；全面优化 `1024px–1279px`（侧栏展开）下群聊、主从双栏、卡片网格与紧凑标签栏布局。
- **随时看清上下文和费用去向**：点聊天顶部的用量标签，就能看到本轮提示词、历史记录和工具输出各自占了多少上下文，也能看到本机正在跑的 CLI 进程；遇到主模型限流，点「换模型重试」或提前设好备用模型自动切换。Monitor 面板内新增 **12 周活跃热力图**与近 7 天柱状图，自动增量记录对话轮次与 token 用量。
- **图片粘贴、批注、SVG 与长文本折叠**：支持剪贴板粘贴或拖拽图片直发多模态模型，并在灯箱里用画笔/矩形/箭头做行内批注后回传输入框；长文本粘贴自动折叠为预览卡片（可展开编辑）；SVG 代码块与 Mermaid 图表均支持安全全屏预览。
- **多目录工作区（Extra Dirs）与可点击文件链接**：点输入框下方的目录胶囊可打开快捷浮层，管理附加目录（跨仓库上下文引用）、一键切换 Git Worktree 或最近项目；回复里的 `path:line` 本地文件路径可直接点击跳转检查器，桌面端还支持在访达/资源管理器中定位或用编辑器打开。
- **语音听写、历史回溯与行内编辑**：输入框与消息行内编辑均内置语音听写按钮（带实时音量柱与字幕预览）；在输入框用 `↑ / ↓` 可快速回溯历史提示词；长用户消息支持自动折叠，悬停即可行内编辑并重发。
- **固定计划条、多选追问与多选分享导出**：运行中会在顶部实时固定显示 Plan/Todo 进度条；需要补充决策时展示单选/多选澄清追问卡片；开启多选模式后可将选中消息导出为 Markdown 或 2× 高清 PNG 分享长图。
- **自定义侧边栏与阅读外观**：在「更多 → 自定义导航」中可拖拽排序、置顶常用菜单、移入「更多」或隐藏不常用入口；点击顶栏外观按钮可调整对话字号（`90%–125%`）及用户气泡样式（填充 / 描边 / 极简）。

## PK 竞技场与三轮共识辩论

- **快捷对局与一键互换**：打开输入框下方「对比 PK」后，可用快捷胶囊一键切换 `本地 vs 云端`、`模型 vs CLI` 或 `CLI vs CLI`，点击中间的 `⇄ VS` 按钮互换 A/B 两侧模型。
- **对比汇总条与费用/速度指标**：双侧完成后自动展示速度差与倍率（如 `⚡ A 快了 5.2s (4.7×)`）、行级相似度百分比、双方 Token 对比、吞吐（`tok/s`）及单槽费用（本地 Ollama/LM Studio/llama.cpp 显示免费）。
- **盲测模式（连同辩论阶段一起隐藏）**：开启盲测后同步隐藏 A/B 模型名、供应商徽章，以及共识辩论第 2 轮交叉质询与第 3 轮裁判模型名，减少先入为主的偏差。
- **行级差异对比**：一键切换为统一 Diff 视图，支持「仅看差异」筛选与可点击展开的相同行折叠条。
- **平局记分与胜率排行榜**：采纳某侧自动记胜负，也可在汇总条点「平局」记录平手；点击顶部奖杯徽章打开 **PK 胜率排行榜**弹窗（Top 5、`W-L-T` 战绩、胜率进度条与显式清空按钮）。
- **导出与下载对比报告**：支持一键 **导出 MD** 复制完整 Markdown 对比报告，或点击 **下载 .md** 保存为 `mateone-pk-comparison.md`（包含 Prompt、指标表、相似度、双方回复与辩论裁决，遵循盲测标签）。

## 30 款本机 CLI 管理与原生多模态

- **统一管理 30 款国内外 CLI**：覆盖 9 款国内生态与 21 款全球生态工具（其中 16 款支持 ACP 暖连接），详见 [CLI 与本地桥接说明](CLI_AND_BRIDGE.md)。
- **筛选、探测与测活**：支持「仅 ACP」筛选、关键字搜索与一键清空、自动探测本机配置模型标签、单测与批量就绪测试（`plan` 只读模式）、损坏 Shim 自动过滤及版本更新检查。
- **四协议原生图片多模态**：支持粘贴/拖拽图片直发本地 Ollama、云端/Magpie 及支持图片能力的本机 CLI，由 Rust `llm-bridge` 在 OpenAI Chat / Responses / Anthropic / Gemini 间实时转换图片结构。

## 常用快捷键

- `Cmd/Ctrl + K`：打开全局命令面板。
- `Cmd/Ctrl + B`：收起或展开左侧边栏。
- `Cmd/Ctrl + \`：收起或展开右侧文件 / Diff / 终端检查器。
- `Cmd/Ctrl + F`：在当前会话内查找高亮文本。
- `Cmd/Ctrl + /`：打开可搜索快捷键速查表。
- `Cmd/Ctrl + = / - / 0`：放大 / 缩小 / 重置对话字号（`90%–125%`）。
- `Alt + B`：PK 模式下切换盲测模式（焦点不在输入框时生效）。
- `Alt + D`：PK 双侧完成后切换差异对比视图（焦点不在输入框时生效）。
- `↑ / ↓`：在输入框内回溯历史发送过的提示词。
- `Enter` / `Shift + Enter`：发送消息 / 换行。
- `Esc`：关掉 `/` 命令菜单、`@` 引用浮层、查找条或目录/外观弹窗。
