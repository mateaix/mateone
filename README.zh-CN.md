[![MateOne · 多个智能体，一个工作台。](docs/public/readme/zh-CN-cover.png)](docs/public/readme/zh-CN-cover.svg)

[English](README.md) · **简体中文** · [日本語](README.ja.md) · [Español](README.es.md) · [한국어](README.ko.md)　｜　[产品介绍](docs/content/zh-CN/start/product.md) · [快速开始](#快速开始) · [桌面应用](docs/content/zh-CN/start/desktop.md) · [双平面系统架构](#双平面系统架构)

> 个人免 Java 15 秒启动 · 支持 15 个本机编程 CLI · 5 语种界面 · Apache 2.0

**MateOne 是一个开源 AI 工作台。** 在浏览器里，你可以请两个模型分别评审一份需求。在桌面端，你可以让伙伴读本机仓库、查 Git 差异，也可以让一位伙伴改代码，另一位写测试。

**先确认用户该看到什么，再决定要改哪行代码。** 如果两份回答对按钮的数量都意见不一，先让双方互审。规则定了，再让一位伙伴查计时器，另一位按用户的操作写测试。到评审时，你手里既有代码差异，也有能复现问题的步骤。

同时在用 Codex、Claude Code 或 Gemini CLI？[比较 Orca、T3 Code、AionUi、cmux、Happy 和 MateOne 怎样管理本机 CLI](docs/content/zh-CN/start/compare.md)。

已经在 Magpie 里配置了模型和路由组，可以[直接接入 Magpie](docs/content/zh-CN/models/local.md#接入-magpie)，再从工作台同步模型列表。

> 产品说明写着「删除后 10 秒内可撤销」。测试同事却说，第 6 秒按钮就没了。

## 1 · 比较方案

**第 0 秒删掉「周报」，第 6 秒又删掉「预算」。第 9 秒点撤销，能找回哪一条？**

打开「对比 PK」，给两个模型发同一个问题。要求它们分别画出第 6、9、10 秒的界面。读答案时，留意一个容易漏掉的细节。

| 两种可能的设计 | 第 9 秒撤销「预算」后 |
| --- | --- |
| 新提示顶掉旧提示 | 「周报」的按钮早在第 6 秒就消失了，用户少了 4 秒。 |
| 每条笔记独立计时 | 「周报」还有 1 秒可以撤销。恢复「预算」不会改变它的期限。 |

[![模型对比 · 为同一份需求选择两个模型](docs/public/readme/zh-CN-arena.png)](docs/public/screens/zh-CN-arena.png)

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

[![代码审查 · 在工作台右侧检查 Git 差异](docs/public/readme/zh-CN-diff.png)](docs/public/screens/zh-CN-diff.png)

在 `/diff` 里检查计时器是否按笔记编号保存，再看测试有没有覆盖连续删除。**`/review` 会立即发送未暂存的差异。** 已经执行过 `git add` 的内容要单独核对。使用云端模型前请确认代码允许外发。

[本机工具](docs/content/zh-CN/models/local.md) · [代码审查](docs/content/zh-CN/workspace/review.md)

## 3 · 团队交付

**删完「周报」后刷新页面，撤销按钮还要留着吗？** 如果实现和测试都默认刷新会清空提示，测试全绿也回答不了这个问题。发布前把决定交给负责人，并留下可追溯的记录。

1. 在工作流里并行检查文案和回归结果。文案写了什么，测试就要覆盖什么。
2. 把两份结果交到审批节点。负责人确认刷新后的行为，必要时补上用例再通过。
3. 审批通过后，工作流会继续执行你配置的步骤。发布动作需要单独配置和验证。

中途切走了？回到任务收件箱，先看「待你确认」。暂时顾不上的任务可以延后两小时。

[![团队交付 · 两条并行检查汇合到人工审批节点](docs/public/readme/zh-CN-approval.png)](docs/public/screens/zh-CN-approval.png)

[流程审批](docs/content/zh-CN/workspace/workflow.md) · [定时任务](docs/content/zh-CN/workspace/agents.md)

## 快速开始

先按你的使用场景选一条启动方式。

### 方式 A · 个人直接在电脑上用（不用装 Java 和数据库）

对话、15 个本机编程 CLI、Ollama/Magpie、文件与 Git 差异审阅、本机记忆、伙伴协作和后台 Cron 定时任务，全部只跑在你自己的电脑上：

- **桌面安装包（`.dmg` / `.exe` / `.deb`）**：前往 [Releases 页面](https://github.com/mateai/mateone/releases) 下载对应系统安装包，首次打开说明见[桌面应用指南](docs/content/zh-CN/start/desktop.md)。
- **终端单文件启动**：

```bash
curl -fsSL https://raw.githubusercontent.com/mateai/mateone/main/scripts/install.sh | bash
mateone start --open
```

如果你手头有源码仓库，直接运行：

```bash
make start      # 自动打包静态前端，并打开 http://127.0.0.1:5173/chat?mode=local
make dev-local  # 纯本地开发模式（Vite 热更新 + Rust 服务，不用装 JDK）
```

### 方式 B · 给团队部署使用（多账号、共享额度、流程审批）

使用预构建镜像直接启动，不用在本机等编译：

```bash
docker compose -f docker-compose.prebuilt.yml up -d
```

或者从源码构建镜像 / 启动完整开发栈：

```bash
cp .env.example .env
docker compose up --build -d
```

```bash
make doctor     # 检查本机环境、端口占用、Ollama 与已安装的 CLI
make dev        # 全栈开发模式（Rust :8081-8084 + Java :18080 + Web :5173）
```

打开 [MateOne 工作台](http://127.0.0.1:3000)，登录账号（或点击「跳过登录（本机模式）」），在「设置 → 模型供应商」里[接入一个模型](docs/content/zh-CN/models/models.md)即可开始试用。Compose 会同时拉起 Web、Java、Rust 与 PostgreSQL，但不会自动挂载你的代码目录或下载模型权重。只用容器里的模型时，连接模式选「仅远程后端」；要读取电脑上的仓库与 CLI，按[桌面应用指南](docs/content/zh-CN/start/desktop.md)接入本机。

<details>
<summary>工作台快捷操作与运行监控</summary>

- `/connect` 接入模型、本机引擎或消息机器人，`/hire` 创建伙伴，`/task` 新建任务。
- `@伙伴名` 调用指定伙伴，同时选择两位伙伴可并排比较结果。
- 在对话里确认或拒绝工具权限，按轮次检查变更集，回滚前先确认相关文件没有后续改动。
- 在 Monitor 查看当前会话用量和本机进程。要比较路由策略的估算费用，打开[智能路由](docs/content/zh-CN/models/accounts.md)。
- 在设置中切换简体中文、英语、日语、西班牙语或韩语。

</details>

## 选择连接模式

| 你的环境 | 选择模式 | 工作在哪里完成 |
| --- | --- | --- |
| 自己电脑上用（免 Java / 免数据库） | 纯本地模式（免 Java） | 对话、15 个本机 CLI、Ollama/Magpie、文件与 Diff、本地记忆、伙伴协同与 Cron 后台定时任务全部在 `~/.mateone/` 本地完成。 |
| 团队账号，电脑上有自己的仓库 | 混合模式 | Java 管理团队账号、共享会话和审批；本机 Rust 引擎处理本地文件、Git 与 CLI。 |
| 只有浏览器，或只运行了容器服务端 | 仅远程后端 | 团队后端调用它自己能访问的模型与目录。 |

[连接设置](docs/content/zh-CN/start/settings.md) · [本地数据与备份](docs/content/zh-CN/engineering/storage.md)

## 双平面系统架构

**为什么能看见团队会话，却读不到本机仓库？** 这两次操作走的是不同的路径。混合模式下，工作台向 Java 请求团队数据，也能直接访问本机 Rust 引擎。Java 还可以调用后端配置的 Rust 服务，图中用虚线标出。

[![双平面架构 · 工作台、Java 控制面、Rust 执行面与数据去向](docs/public/architecture.zh-CN.png)](docs/public/architecture.zh-CN.svg)

桌面端与 Compose 均统一使用 Rust 端口 `8081–8084`。排查 `/diff` 失败时，先确认工作目录在哪台机器上，再检查对应的 `agent-runtime`。本机运行的 CLI 也可能访问云端模型。

[技术架构](docs/content/zh-CN/engineering/architecture.md) · [桌面打包](docs/content/zh-CN/engineering/packaging.md) · [架构说明](ARCHITECTURE.md)

## 进一步了解

- **使用工作台** · [用户手册](docs/USER_GUIDE.md) · [本地 CLI 与模型桥接](docs/CLI_AND_BRIDGE.md)
- **部署与集成** · [本地开发、桌面端与团队部署](docs/DEPLOYMENT.md) · [API 参考](docs/API.md) · [架构说明](ARCHITECTURE.md)
- **参与项目** · [贡献指南](CONTRIBUTING.md) · [治理模型](GOVERNANCE.md) · [行为准则](CODE_OF_CONDUCT.md) · [支持与求助](SUPPORT.md) · [更新日志](CHANGELOG.md) · [安全问题反馈](SECURITY.md) · [全部文档](docs/README.md)

MateOne 使用 [Apache 2.0 许可证](LICENSE)（详见 [NOTICE](NOTICE)）。
