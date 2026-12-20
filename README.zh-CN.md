[![MateOne · 多个智能体，一个工作台。](docs/public/readme/zh-CN-cover.png)](docs/public/readme/zh-CN-cover.svg)

[English](README.md) · **简体中文** · [日本語](README.ja.md) · [Español](README.es.md) · [한국어](README.ko.md)　｜　[产品介绍](docs/content/zh-CN/start/product.md) · [快速开始](#快速开始) · [桌面应用](docs/content/zh-CN/start/desktop.md) · [双平面系统架构](#双平面系统架构)

[GitHub · 源代码](https://github.com/mateaix/mateone) · [发行版本](https://github.com/mateaix/mateone/releases) · [Issues](https://github.com/mateaix/mateone/issues)

> 个人模式免 Java · 支持 15 个编程 CLI · 5 种界面语言 · Apache 2.0

**MateOne 是一款开源 AI 工作台，把模型对比、本机编程助手和团队审批放在一起。** 在竞技场里对照两种需求解读，让常用的 CLI 找到相关代码，再逐行检查 Git 差异，决定是否接受修改。

[试发第一条消息](docs/content/zh-CN/start/intro.md) · [接入本机 CLI](docs/content/zh-CN/models/local.md) · [审查补丁](docs/content/zh-CN/workspace/review.md) · [配置审批](docs/content/zh-CN/workspace/workflow.md)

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

保持终端运行。打开 [127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local)，[接入一个模型](docs/content/zh-CN/models/models.md)，不带附件发送「只回复 OK」。收到回复说明模型连接可用。本机 CLI 也可能把提示词和代码发送到云端。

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

[MateOne](http://127.0.0.1:3000) · [安装与排查](docs/content/zh-CN/start/install.md) · [连接模式](docs/content/zh-CN/start/settings.md)

> 产品说明写着「删除后 10 秒内可撤销」。测试同事却说，第 6 秒按钮就没了。

## 1 · 比较方案

**第 0 秒删掉「周报」，第 6 秒又删掉「预算」。第 9 秒点撤销，能找回哪一条？**

打开「对比 PK」，给两个模型发同一个问题。要求它们分别画出第 6、9、10 秒的界面。读答案时，留意一个容易漏掉的细节。

| 两种可能的设计 | 第 9 秒撤销「预算」后 |
| --- | --- |
| 新提示顶掉旧提示 | 「周报」的按钮早在第 6 秒就消失了，用户少了 4 秒。 |
| 每条笔记独立计时 | 「周报」还有 1 秒可以撤销。恢复「预算」不会改变它的期限。 |

[![模型对比 · 为同一份需求选择两个模型](docs/public/readme/zh-CN-arena.png)](docs/public/screens/zh-CN-arena.webp)

如果每条笔记都该有完整的 10 秒，验收用例可以这样写。**第 9 秒恢复「预算」后，「周报」的撤销按钮还在。到第 10 秒，它才消失。**

两边结论相同，也可能漏掉同一个问题。等两份回答出来，点「发起共识辩论」，让双方互相找漏洞，再读裁判的汇总。先看它引用了哪些条件，尤其是需求里没写的「刷新页面」怎么处理。互审和汇总会增加模型调用。

[试一次需求评审](docs/content/zh-CN/start/intro.md) · [模型对比](docs/content/zh-CN/workspace/arena.md)

## 2 · 协同开发

**把刚才的决定带进仓库。** 在桌面端选好工作目录，把验收标准交给编程智能体。先问一个能用代码回答的问题。

```text
请找出删除笔记、显示撤销提示和清理计时器的代码，列出文件名和函数。
第二次删除会不会清掉第一条的计时器？请给出依据。
先写一条能复现问题的测试，等我确认后再改实现。
```

只查计时器时，用 `@` 选取相关文件就够了。需要分工时，在[智能体团队](docs/content/zh-CN/workspace/orca.md)里给两位成员不同的任务。一位查删除逻辑，另一位从用户操作写回归测试。点「拆解并执行」后，两位成员就会开始工作。需要隔离改动时，先给各自分配工作树。

[![代码审查 · 在工作台右侧检查 Git 差异](docs/public/readme/zh-CN-diff.png)](docs/public/screens/zh-CN-diff.webp)

在 `/diff` 里检查计时器是否按笔记编号保存，再看测试有没有覆盖连续删除。**`/review` 会立即发送未暂存的差异。** 已经执行过 `git add` 的内容要单独核对。使用云端模型前请确认代码允许外发。

[本机工具](docs/content/zh-CN/models/local.md) · [代码审查](docs/content/zh-CN/workspace/review.md)

<details>
<summary>工作台快捷操作与运行监控</summary>

- `/connect` 接入模型、本机引擎或消息机器人，`/hire` 创建伙伴，`/task` 新建任务。
- `@伙伴名` 调用指定伙伴，同时选择两位伙伴可并排比较结果。
- 在对话里确认或拒绝工具权限，按轮次检查变更集，回滚前先确认相关文件没有后续改动。
- 在 Monitor 查看当前会话用量和本机进程。要比较路由策略的估算费用，打开[智能路由](docs/content/zh-CN/models/accounts.md)。
- 支持粘贴/拖拽图片并做行内批注回传、快捷工作区浮层（多目录 Extra Dirs / Git Worktree / 最近项目）、语音听写、顶部固定 Plan/Todo 进度条、交互式单选/多选追问卡片，以及多选导出 Markdown / 2× PNG 分享卡。
- 支持自定义侧栏导航排序/置顶/隐藏、Monitor 12 周活跃热力图、阅读字号缩放（`⌘-`/`⌘+`/`⌘0`）与用户气泡样式切换，以及 `⌘F` 会话内查找和 `⌘/` 快捷键速查表。
- 在设置中切换简体中文、英语、日语、西班牙语或韩语。

</details>

## 3 · 团队交付

**删完「周报」后刷新页面，撤销按钮还要留着吗？** 如果实现和测试都默认刷新会清空提示，测试全绿也回答不了这个问题。发布前把决定交给负责人，并留下可追溯的记录。

1. 在工作流里并行检查文案和回归结果。文案写了什么，测试就要覆盖什么。
2. 把两份结果交到审批节点。负责人确认刷新后的行为，必要时补上用例再通过。
3. 审批通过后，工作流会继续执行你配置的步骤。发布动作需要单独配置和验证。

中途切走了？回到任务收件箱，先看「待你确认」。暂时顾不上的任务可以延后两小时。

[![团队交付 · 两条并行检查汇合到人工审批节点](docs/public/readme/zh-CN-approval.png)](docs/public/screens/zh-CN-approval.webp)

[流程审批](docs/content/zh-CN/workspace/workflow.md) · [定时任务](docs/content/zh-CN/workspace/agents.md)

## 选择连接模式

| 你的环境 | 选择模式 | 工作在哪里完成 |
| --- | --- | --- |
| 自己电脑上用（免 Java / 免数据库） | 纯本地模式（免 Java） | 本机引擎读取选定目录，调用已安装的 CLI。 |
| 团队账号，电脑上有自己的仓库 | 混合模式 | Java 管理团队账号、共享会话和审批；本机 Rust 引擎处理本地文件、Git 与 CLI。 |
| 只有浏览器，或只运行了容器服务端 | 仅远程后端 | 团队后端调用它自己能访问的模型与目录。 |

[连接设置](docs/content/zh-CN/start/settings.md) · [本地数据与备份](docs/content/zh-CN/engineering/storage.md)

## 双平面系统架构

**为什么能看见团队会话，却读不到本机仓库？** 这两次操作走的是不同的路径。混合模式下，工作台向 Java 请求团队数据，也能直接访问本机 Rust 引擎。Java 还可以调用后端配置的 Rust 服务，图中用虚线标出。

[![双平面架构 · 工作台、Java 控制面、Rust 执行面与数据去向](docs/public/architecture.zh-CN.png)](docs/public/architecture.zh-CN.svg)

桌面端与 Compose 均统一使用 Rust 端口 `8081–8084`。排查 `/diff` 失败时，先确认工作目录在哪台机器上，再检查对应的 `agent-runtime`。本机运行的 CLI 也可能访问云端模型。

[技术架构](docs/content/zh-CN/engineering/architecture.md) · [桌面打包](docs/content/zh-CN/engineering/packaging.md) · [架构说明](ARCHITECTURE.md)

## 进一步了解

同时在用 Codex、Claude Code 或 Gemini CLI？[比较 Orca、T3 Code、AionUi、cmux、Happy 和 MateOne 怎样管理本机 CLI](docs/content/zh-CN/start/compare.md)。

已经在 Magpie 里配置了模型和路由组，可以[直接接入 Magpie](docs/content/zh-CN/models/local.md#接入-magpie)，再从工作台同步模型列表。

- **使用工作台** · [用户手册](docs/USER_GUIDE.md) · [本地 CLI 与模型桥接](docs/CLI_AND_BRIDGE.md)
- **部署与集成** · [本地开发、桌面端与团队部署](docs/DEPLOYMENT.md) · [API 参考](docs/API.md) · [架构说明](ARCHITECTURE.md)
- **参与项目** · [贡献指南](CONTRIBUTING.md) · [治理模型](GOVERNANCE.md) · [行为准则](CODE_OF_CONDUCT.md) · [支持与求助](SUPPORT.md) · [更新日志](CHANGELOG.md) · [安全问题反馈](SECURITY.md) · [全部文档](docs/README.md)

## 求助与参与贡献

[报告缺陷](https://github.com/mateaix/mateone/issues/new?template=bug_report.yml) · [提出功能建议](https://github.com/mateaix/mateone/issues/new?template=feature_request.yml) · [私下报告漏洞](SECURITY.md)

反馈时附上系统、连接模式、复现步骤和预期结果，删去密钥、私有路径与项目内容。首次贡献可以从复现一个安装问题开始，把缺失的检查步骤补到[五语指南](docs/README.md)。

MateOne 使用 [Apache 2.0 许可证](LICENSE)（详见 [NOTICE](NOTICE)）。
