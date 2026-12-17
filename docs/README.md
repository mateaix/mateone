# MateOne Docs

[简体中文](content/zh-CN/start/home.md) · [English](content/en/start/home.md) · [日本語](content/ja/start/home.md) · [Español](content/es/start/home.md) · [한국어](content/ko/start/home.md)

[桌面应用](content/zh-CN/start/desktop.md) · [GitHub 开源项目](https://github.com/mateaix/mateone) · [桌面端 Releases](https://github.com/mateaix/mateone/releases)

GitHub 项目和发布页目前公开访问返回 404。已有源码时，可按桌面应用指南在本机构建。

## 打开文档站

安装 Node.js 22.12+ 和 npm，在仓库根目录运行以下命令。阅读文档无需启动 MateOne 后端。

```bash
npm --prefix docs ci
npm --prefix docs run dev -- --host 127.0.0.1 --port 5174
```

打开 [中文首页](http://127.0.0.1:5174/#zh-CN/home)，按 Ctrl / ⌘ + K 搜索。右上角切换语言和外观。点击操作截图可以放大。

## 中文手册

- 快速入门 · [首页](content/zh-CN/start/home.md) · [产品介绍](content/zh-CN/start/product.md) · [初次使用](content/zh-CN/start/intro.md) · [工具选型](content/zh-CN/start/compare.md) · [安装启动](content/zh-CN/start/install.md) · [桌面应用](content/zh-CN/start/desktop.md) · [连接设置](content/zh-CN/start/settings.md)
- 模型配置 · [模型接入](content/zh-CN/models/models.md) · [接口配置](content/zh-CN/models/provider.md) · [本机工具](content/zh-CN/models/local.md) · [模型管理](content/zh-CN/models/manage.md) · [账号管理](content/zh-CN/models/accounts.md)
- 日常使用 · [对话技巧](content/zh-CN/workspace/chat.md) · [模型对比](content/zh-CN/workspace/arena.md) · [代码审查](content/zh-CN/workspace/review.md) · [团队分工](content/zh-CN/workspace/orca.md) · [定时任务](content/zh-CN/workspace/agents.md) · [流程审批](content/zh-CN/workspace/workflow.md)
- 工程指南 · [桌面打包](content/zh-CN/engineering/packaging.md) · [技术架构](content/zh-CN/engineering/architecture.md) · [本地数据](content/zh-CN/engineering/storage.md)
- 使用帮助 · [常见问题](content/zh-CN/support/help.md)

## 参考资料

- [工作台入口和快捷键](USER_GUIDE.md) · [本机 CLI 与模型桥接](CLI_AND_BRIDGE.md)
- [部署指南](DEPLOYMENT.md) · [接口参考](API.md) · [系统架构](../ARCHITECTURE.md) · [界面规范](UI_DESIGN_SPEC.md)

## 维护与构建

每篇文章独立存放在 `content/<语言>/<栏目>/<主题>.md` 中。例如，中文版的[代码审查](content/zh-CN/workspace/review.md)与[英文版](content/en/workspace/review.md)使用相同的文件名。

- `start/` 包括初次使用、安装启动、桌面应用和连接设置。
- `models/` 按接入方式、供应商配置、本机工具、模型和账号管理组织。
- `workspace/` 包括对话、对比、审查、定时任务和审批。
- `engineering/` 包括安装包制作、服务调用和工作区备份。架构图的 SVG 源文件与 PNG 预览放在 `public/diagrams/`。
- `support/` 收录故障排查。

每篇用一个一级标题，二级标题生成页内目录。跨文章链接使用相对路径，例如从入门文章链接到 `../workspace/review.md`。截图放在 `public/screens/`，文章用 `../../../public/screens/` 引用，避免截入私人账号和项目内容。

新增页面时，在五种语言的对应栏目中创建同名文件，在 `src/catalog.js` 登记主题、图标、栏目和四字中文菜单。各语言的二级标题按相同顺序组织，切换语言时才能落到同一步骤。主题文件名决定站内地址，修改文章标题不会改变页面地址。

```bash
npm --prefix docs run build
npm --prefix docs run preview
```

构建产物为 `docs/dist/`。将其中的内容放在静态服务器上即可，路由使用 URL 哈希，支持子目录部署。
