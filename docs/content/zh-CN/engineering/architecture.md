# 从打开桌面窗口到读出一份 Git 差异

假设你已经登录团队账号，在对话里输入了 `/diff`。浏览器能显示团队会话，并不能说明电脑上的仓库也能被读取。下面沿着这一次操作，看哪些请求留在本机，哪些会访问后端。

## 桌面窗口加载什么

开发时 Tauri 从 `http://127.0.0.1:5173` 加载 React 工作台。安装版使用构建时嵌入的 Web 资源。两者共用 `apps/web`，所以对话、模型选择器和设置界面基本一致。

![绿色表示桌面进程管理，橙色表示本机服务调用，蓝色表示团队后端连接。](../../../public/diagrams/zh-CN-desktop.png)

[SVG](../../../public/diagrams/zh-CN-desktop.svg) · [PNG](../../../public/diagrams/zh-CN-desktop.png)

工作台通过 Tauri IPC 查询桌面运行状态，或要求重启托管引擎。文件、Git 和模型操作则通过 HTTP 请求对应服务。想定位一次失败的文件读取，可以先看 `apps/web/src/lib/localRuntime.ts`，不用从窗口渲染代码开始查。

## 谁启动和关闭本机引擎

桌面启动器 `apps/desktop/src-tauri/src/lib.rs` 会请求两个服务的 `/health`。只有两处都返回 HTTP 200 且包含预期服务名，才会复用已有引擎。8083 和 8084 需另行检查。

- `8081` → `mateone-llm-bridge`
- `8082` → `mateone-agent-runtime`

启动时依次查找 `MATEONE_CLI_BIN`、桌面主程序旁的可执行文件、release 和 debug 构建产物，最后尝试 `PATH`。退出时只停止自己启动的子进程。仅一项检查成功时，先排查端口占用。

## 四个端口各负责什么

一个 `mateone daemon` 可以同时提供四项服务（桌面端、独立 CLI 与容器版默认统一使用 **8081–8084** 端口；使用 `mateone start` 时还会同时在 **5173** 端口提供工作台界面，并自动把实际端口注入页面）：

- **8081 · llm-bridge**：发现本机模型，探测供应商，处理模型协议转换。
- **8082 · agent-runtime**：读取项目文件、计算 Git 差异、运行 CLI、提供本地工作区存储、托管项目一键启停（`project_runtime`）、内置运行环境检测与安装（`toolchains`），以及带越权防护的本地媒体/3D 文件流式预览（`media_routes`）。
- **8083 · relay**：处理设备配对、在线状态和设备连接。
- **8084 · mcp-gateway**：提供 MCP 服务注册、工具列表与调用接口。

```bash
curl -fsS http://127.0.0.1:8081/health
curl -fsS http://127.0.0.1:8082/health
curl -fsS http://127.0.0.1:8083/health
curl -fsS http://127.0.0.1:8084/health
```

逐项看结果。8081 正常但 8082 不通时，模型探测仍可能工作，文件和 Git 会受影响。四个健康检查都通过，也需要单独检查模型权限与项目目录。

## 一次请求怎样走

1. 在本地或混合模式打开 `/diff`，工作台优先向 Runtime 请求 Git 上下文和差异。纯本地模式下本机调用失败会直接返回错误，混合模式的部分操作会尝试后端。远程后端必须能访问自己的工作目录。
2. 仅查看差异和把差异发给模型是两个动作。选择 `/review` 后，工作台会把未暂存差异加入请求。若选择云端模型，内容可能离开电脑。
3. 账号、团队会话和工作流可由 Java 后端管理。后端还可按配置调用自己的 Rust 服务。后端所用的 `127.0.0.1` 指向后端所在环境。

![工作台直连本机服务与后端访问 Rust 是两条独立路径。](../../../public/architecture.zh-CN.png)

[SVG](../../../public/architecture.zh-CN.svg) · [PNG](../../../public/architecture.zh-CN.png)

## 源码中从哪里查

- **接口入口**：`java/mateone-interfaces` 接收请求，`mateone-application` 编排用例，`mateone-domain` 表达业务规则，`mateone-infrastructure` 提供数据库和 Rust 客户端实现。
- **本地请求**：`apps/web/src/lib/api.ts` 与 `localWorkspaceStore.ts` 决定哪些请求进入本地存储；`rust/crates/agent-runtime/src/server.rs` 注册实际接口。
- **运行与打包**：`rust/crates/cli/src/lib.rs` 定义 CLI 默认值，桌面端在启动时显式覆盖端口。想核对随包程序的位置，参见[桌面打包](packaging.md)。
