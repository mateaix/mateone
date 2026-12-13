[![MateOne · 多个智能体，一个工作台。](docs/public/readme/zh-CN-cover.png)](docs/public/readme/zh-CN-cover.svg)

[English](README.md) · **简体中文**　｜　[产品介绍](docs/content/zh-CN/start/product.md) · [快速开始](#快速开始) · [桌面应用](docs/content/zh-CN/start/desktop.md) · [双平面系统架构](#双平面系统架构)

**MateOne 是一个开源 AI 工作台。** 你可以把两个模型的答案摆在一起，让编程智能体在自己的仓库里验证方案，再把需要人拍板的环节交给团队。

想象三个尺度的宇宙文明。**L3** 在一座星系里汇集不同的声音，**L4** 让相隔遥远的星系协同工作，**L5** 让各自独立的世界共同遵守一套约定。借这个科幻比喻，看看一个团队怎样把一句话做成可以交付的功能。

> 「删除笔记后，用户有 10 秒钟可以撤销。」

## L3 · 比较方案

**第 0 秒删掉「周报」，第 6 秒又删掉「预算」。第 9 秒点撤销，能找回哪一条？**

打开「对比 PK」，给两个模型发同一个问题。要求它们分别画出第 6、9、10 秒的界面。读答案时，留意一个容易漏掉的细节。

| 两种可能的设计 | 第 9 秒撤销「预算」后 |
| --- | --- |
| 新提示顶掉旧提示 | 「周报」的按钮早在第 6 秒就消失了，用户少了 4 秒。 |
| 每条笔记独立计时 | 「周报」还有 1 秒可以撤销。恢复「预算」不会改变它的期限。 |

[![模型对比 · 为同一份需求选择两个模型](docs/public/readme/zh-CN-arena.png)](docs/public/screens/zh-CN-arena.png)

假设团队选了第二种，验收标准就能写成一句话。**删除第二条笔记时，第一条的撤销按钮仍然可用，到期时间保持不变。** 采纳回答前，先复制另一份里值得保留的内容。两边会分别请求模型，也可能分别计费。

[试一次需求评审](docs/content/zh-CN/start/intro.md) · [模型对比](docs/content/zh-CN/workspace/arena.md)

## L4 · 协同开发

**把刚才的决定带进仓库。** 在桌面端选好工作目录，把验收标准交给编程智能体。先问一个能用代码回答的问题。

```text
请找出删除笔记、显示撤销提示和清理计时器的代码，列出文件名和函数。
第二次删除会不会清掉第一条的计时器？请给出依据。
先写一条能复现问题的测试，等我确认后再改实现。
```

用 `@` 选取相关文件，或让 Orca 里的伙伴分别负责实现、测试和审查。若两位伙伴都需要改代码，先划分文件范围，或使用独立的 Git 工作树。

[![代码审查 · 在工作台右侧检查 Git 差异](docs/public/readme/zh-CN-diff.png)](docs/public/screens/zh-CN-diff.png)

在 `/diff` 里检查计时器是否按笔记编号保存，再看测试有没有覆盖连续删除。**`/review` 会立即发送未暂存的差异。** 已经执行过 `git add` 的内容要单独核对。使用云端模型前请确认代码允许外发。

[本机工具](docs/content/zh-CN/models/local.md) · [代码审查](docs/content/zh-CN/workspace/review.md)

## L5 · 团队交付

**测试通过了，但刷新页面后，还要恢复那 10 秒吗？** 这是要由产品负责人确认的规则。把它写进发布工作流，下一次就不用靠谁记得在群里问一句。

1. 让文案复核和回归检查并行进行。前者确认用户看到的承诺，后者记录两条笔记各自的到期时间。
2. 两份结果都交到审批节点。负责人核对刷新后的行为，有疑问就退回补充。
3. 审批后按配置继续。若要真正部署，还需配置并验证部署动作。周期性检查可以另设定时任务。

[![团队交付 · 两条并行检查汇合到人工审批节点](docs/public/readme/zh-CN-approval.png)](docs/public/screens/zh-CN-approval.png)

[流程审批](docs/content/zh-CN/workspace/workflow.md) · [定时任务](docs/content/zh-CN/workspace/agents.md)

## 快速开始

已有团队地址，直接登录，选择一个可用模型就能试上面的需求。已有 Codex 或其他编程 CLI，按[桌面应用指南](docs/content/zh-CN/start/desktop.md)连接本机项目。

自行部署时，安装带 Compose 的 Docker，在仓库根目录运行以下命令。

```bash
docker compose up --build -d
```

打开 [MateOne 工作台](http://127.0.0.1:3000)，注册或登录。在「设置 → 模型供应商」中[接入模型](docs/content/zh-CN/models/models.md)，新建对话。只有一个模型时也可以直接试问。

Compose 会启动 Web、Java、Rust 和 PostgreSQL。模型权重和宿主机项目目录需要另外准备。只使用容器服务时，选择「仅远程后端」。

<details>
<summary>工作台快捷操作与运行监控</summary>

- `/connect` 接入模型、本机引擎或消息机器人，`/hire` 创建伙伴，`/task` 新建任务。
- `@伙伴名` 调用指定伙伴，同时选择两位伙伴可并排比较结果。
- 在对话里确认或拒绝工具权限，按轮次检查变更集，回滚前先确认相关文件没有后续改动。
- 在 Monitor 面板查看令牌用量、费用、上下文和本机进程，按需释放空闲引擎。
- 在设置中切换简体中文、英语、日语、西班牙语或韩语。

</details>

## 选择连接模式

| 你的环境 | 选择模式 | 工作在哪里完成 |
| --- | --- | --- |
| 团队账号，电脑上有自己的仓库 | 混合模式 | Java 管理团队会话和流程，本机 Rust 引擎处理本地文件与 Git。 |
| 只有浏览器，或只运行了 Compose | 仅远程后端 | 后端调用它能访问的服务和工作目录。 |
| 在电脑上保存工作记录 | 纯本地离线 | 支持的会话操作使用本地存储。能否断网运行还取决于模型和 CLI。 |

[连接设置](docs/content/zh-CN/start/settings.md) · [本地数据与备份](docs/content/zh-CN/engineering/storage.md)

## 双平面系统架构

**为什么能看见团队会话，却读不到本机仓库？** 这两次操作走的是不同的路径。混合模式下，工作台向 Java 请求团队数据，也能直接访问本机 Rust 引擎。Java 还可以调用后端配置的 Rust 服务，图中用虚线标出。

[![双平面架构 · 工作台、Java 控制面、Rust 执行面与数据去向](docs/public/architecture.zh-CN.png)](docs/public/architecture.zh-CN.svg)

图中 `8081–8084` 是桌面端指定的四个端口。Compose 使用 `4900–4903`。排查 `/diff` 失败时，先确认工作目录在哪台机器上，再检查对应的 `agent-runtime`。本机运行的 CLI 也可能访问云端模型。

[技术架构](docs/content/zh-CN/engineering/architecture.md) · [桌面打包](docs/content/zh-CN/engineering/packaging.md) · [架构说明](ARCHITECTURE.md)

## 进一步了解

- **使用工作台** · [用户手册](docs/USER_GUIDE.md) · [本地 CLI 与模型桥接](docs/CLI_AND_BRIDGE.md)
- **部署与集成** · [本地开发、桌面端与团队部署](docs/DEPLOYMENT.md) · [API 参考](docs/API.md) · [架构说明](ARCHITECTURE.md)
- **参与项目** · [贡献指南](CONTRIBUTING.md) · [安全问题反馈](SECURITY.md) · [全部文档](docs/README.md)

MateOne 使用 [Apache 2.0 许可证](LICENSE)。
