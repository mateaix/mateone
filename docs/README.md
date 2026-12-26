# MateOne 文档导航

[简体中文](content/zh-CN/start/home.md) · [English](content/en/start/home.md) · [日本語](content/ja/start/home.md) · [Español](content/es/start/home.md) · [한국어](content/ko/start/home.md)

[桌面应用](content/zh-CN/start/desktop.md) · [GitHub 开源项目](https://github.com/mateaix/mateone) · [Releases 发布页](https://github.com/mateaix/mateone/releases)

> **前后端同仓开源**（Desktop + Web + Rust 本机引擎 + Java 团队后端）· **30 款编程 CLI**（16 款 ACP 暖连接）· **并排对比与共识辩论** · **四协议图片桥接** · **不采集遥测** · **Apache 2.0**

## Find your guide · 按任务查找

| Language | Install | Connect a model | Troubleshoot |
| --- | --- | --- | --- |
| English | [Install](content/en/start/install.md) | [Models](content/en/models/models.md) | [Help](content/en/support/help.md) |
| 简体中文 | [安装](content/zh-CN/start/install.md) | [模型接入](content/zh-CN/models/models.md) | [排查问题](content/zh-CN/support/help.md) |
| 日本語 | [起動](content/ja/start/install.md) | [モデル接続](content/ja/models/models.md) | [ヘルプ](content/ja/support/help.md) |
| Español | [Instalación](content/es/start/install.md) | [Modelos](content/es/models/models.md) | [Ayuda](content/es/support/help.md) |
| 한국어 | [설치](content/ko/start/install.md) | [모델 연결](content/ko/models/models.md) | [도움말](content/ko/support/help.md) |

## Preview and contribute · 参与文档维护

From the repository root, run `npm --prefix docs ci` with Node.js 22.12+ and start the preview below. Open the [English site](http://127.0.0.1:5174/#en/home). Edit matching articles in all five languages and preserve the order of second-level headings. Run `python3 docs/check.py` and `npm --prefix docs run build` before submitting a [contribution](../CONTRIBUTING.md).

## 打开交互式文档站

安装 Node.js 22.12+ 和 npm，在仓库根目录运行以下命令。阅读文档无需启动 MateOne 后端。

```bash
npm --prefix docs ci
npm --prefix docs run dev -- --host 127.0.0.1 --port 5174
```

打开 [中文首页](http://127.0.0.1:5174/#zh-CN/home)，按 Ctrl / ⌘ + K 搜索，右上角切换语言和外观，点击操作截图可放大。

## 中文手册目录

- 快速入门 · [首页](content/zh-CN/start/home.md) · [产品介绍](content/zh-CN/start/product.md) · [初次使用](content/zh-CN/start/intro.md) · [工具选型](content/zh-CN/start/compare.md) · [安装启动](content/zh-CN/start/install.md) · [桌面应用](content/zh-CN/start/desktop.md) · [连接设置](content/zh-CN/start/settings.md)
- 模型配置 · [模型接入](content/zh-CN/models/models.md) · [接口配置](content/zh-CN/models/provider.md) · [本机工具](content/zh-CN/models/local.md) · [模型管理](content/zh-CN/models/manage.md) · [账号管理](content/zh-CN/models/accounts.md)
- 日常使用 · [对话技巧](content/zh-CN/workspace/chat.md) · [模型对比](content/zh-CN/workspace/arena.md) · [代码审查](content/zh-CN/workspace/review.md) · [团队分工](content/zh-CN/workspace/orca.md) · [定时任务](content/zh-CN/workspace/agents.md) · [流程审批](content/zh-CN/workspace/workflow.md) · [Blender 3D](content/zh-CN/workspace/blender-mcp.md)
- 工程指南 · [桌面打包](content/zh-CN/engineering/packaging.md) · [技术架构](content/zh-CN/engineering/architecture.md) · [本地数据](content/zh-CN/engineering/storage.md)
- 使用帮助 · [常见问题](content/zh-CN/support/help.md)

## 参考资料

- [工作台入口与实测场景](USER_GUIDE.md) · [本机 CLI 与本地桥接](CLI_AND_BRIDGE.md) · [更新日志](../CHANGELOG.md)
- [v0.3.0 发布说明（中文）](releases/zh-CN/0.3.0.md) · [v0.3.0 Release Notes (EN)](releases/en/0.3.0.md) · [v0.2.1](releases/zh-CN/0.2.1.md) · [v0.2.0](releases/zh-CN/0.2.0.md) · [v0.1.0](releases/zh-CN/0.1.0.md)
- [部署与本地开发指南](DEPLOYMENT.md) · [接口参考](API.md) · [系统架构](../ARCHITECTURE.md) · [界面规范](UI_DESIGN_SPEC.md)

## 维护与构建

每篇文章存放在 `content/<语言>/<栏目>/<主题>.md`。例如中文版的[代码审查](content/zh-CN/workspace/review.md)与[英文版](content/en/workspace/review.md)使用相同文件名。

- `start/`：初次使用、安装启动、桌面应用与连接模式。
- `models/`：供应商配置、本机工具、模型与账号管理。
- `workspace/`：对话、模型对比、代码审查、团队分工、定时任务和流程审批。
- `engineering/`：桌面打包、服务调用原理和本地数据备份。
- `support/`：常见问题排查。

新增或修改页面时，同步五种语言下同名文件中的对应章节，保持 `##` 二级标题顺序一致；主题文件名决定站内地址，修改标题不会改变页面路由。

```bash
python3 docs/check.py
npm --prefix docs run build
npm --prefix docs run preview
```

构建产物输出到 `docs/dist/`，可放到任意静态服务器部署（使用 URL Hash 路由，支持子目录）。

### Publish the static site

Run `npm --prefix docs run build` and serve the contents of `docs/dist/` from a static HTTP server. Each translated guide has its own HTML file, such as `en-install.html` or `zh-CN-install.html#part-1`. Existing links such as `#en/install/1` still work with JavaScript enabled.

For a public release, set `DOCS_SITE_URL` to the site's public directory, including any deployment prefix. Replace the example address before publishing.

```bash
DOCS_SITE_URL=https://example.org/mateone/ npm --prefix docs run build
npm --prefix docs run preview
```

This adds a sitemap, absolute canonical and language links, and localized social preview images. Without a configured URL, the build stays portable and resolves relative metadata in the browser. The build checks every generated page for translated counterparts, descriptions and local article links.

发布前将 `DOCS_SITE_URL` 设为实际访问目录，包含部署子路径。构建会生成站点地图、绝对规范链接、五语互链和分享预览图地址。将 `docs/dist/` 的内容部署到静态服务器即可。未指定地址时使用相对链接，不生成站点地图。

### Performance checks · 性能回归检查

Use Node.js 22.12+ and Chrome. From the repository root, run

```bash
npm --prefix docs ci
npm --prefix docs/performance ci
npm --prefix docs run perf
```

The audit builds the static site, serves it on loopback with gzip compression and initializes Lighthouse on a separate page with no site assets. By default, `npm --prefix docs run perf` audits all five homepages plus all 21 inner guides rotated across all five locales on mobile and desktop. Run `npm --prefix docs run perf:all` to verify all 220 combinations (`22 pages × 5 locales × 2 devices`). Open `docs/performance/reports/summary.json` for the scores. The [GitHub workflow](../.github/workflows/docs-performance.yml) runs a five-language matrix covering all 220 combinations plus the real-browser interactive smoke test (`npm --prefix docs run smoke`) and saves reports for 14 days.

The target is 100 in every category. To allow for CI runner variation, the [regression checks](performance/budget.mjs) require at least 98 for performance and 100 for accessibility, best practices and SEO across every page, forbid lazy-loaded LCP images and `logo.svg` fetches, and enforce these limits:

| Metric | Maximum |
| --- | ---: |
| Largest Contentful Paint | 1,600 ms |
| Total Blocking Time | 100 ms |
| Cumulative Layout Shift | 0.01 |
| JavaScript transferred | 10 KiB |
| Cold-load script requests | 3 |
| Total transfer — home (mobile / desktop) | 60 KiB / 90 KiB |
| Total transfer — inner guides (mobile / desktop) | 95 KiB / 115 KiB |

The audit requires exactly one request for the first homepage diagram. Responsive homepage posters live in `docs/public/diagrams/home-{0,1}-WIDTH.webp` (`cwebp -resize WIDTH HEIGHT -q 80 -m 6`). Responsive inner-page screenshots live in `docs/public/screens/r/<stem>-WIDTH.webp` and are generated by `node docs/scripts/build-responsive-screens.mjs`; full-resolution lossless originals stay in `docs/public/screens/` for the zoom viewer. The build checks encoded WebP widths against every responsive `srcset` descriptor.

五语全部 22 篇页面均通过轻量原生运行时加载，首页和内页首屏不再下载 React、Markdown 解析器、完整语言包、搜索/看图弹窗样式、演示面板或 3D 引擎；内页截图采用 `screens/r/` 响应式 WebP 分辨率梯队，点击放大仍打开 `screens/` 无损原图。CI 使用五语矩阵并行检测全部 220 个组合，并执行真实浏览器交互冒烟测试。
