# MateOne Docs

[简体中文](content/zh-CN.md) · [English](content/en.md) · [日本語](content/ja.md) · [Español](content/es.md) · [한국어](content/ko.md)

## 打开文档站

安装 Node.js 22.12+ 和 npm，在仓库根目录运行以下命令。阅读文档无需启动 MateOne 后端。

```bash
npm --prefix docs ci
npm --prefix docs run dev -- --host 127.0.0.1 --port 5174
```

打开 [中文首页](http://127.0.0.1:5174/#zh-CN/intro)，按 Ctrl / ⌘ + K 搜索。右上角切换语言和外观。点击操作截图可以放大。

## 参考资料

- [工作台入口和快捷键](USER_GUIDE.md) · [本机 CLI 与模型桥接](CLI_AND_BRIDGE.md)
- [部署指南](DEPLOYMENT.md) · [接口参考](API.md) · [系统架构](../ARCHITECTURE.md) · [界面规范](UI_DESIGN_SPEC.md)

## 维护与构建

React + Vite 从 `content/` 加载五份 Markdown。每个一级标题对应一页，二级标题生成页内目录。新增页面时，同步更新五种语言及 `src/catalog.js` 的主题顺序。截图放在 `public/screens/`，使用独立本地配置，避免截入真实账号和项目内容。

```bash
npm --prefix docs run build
npm --prefix docs run preview
```

构建产物为 `docs/dist/`。将其中的内容放在静态服务器上即可，路由使用 URL 哈希，支持子目录部署。
