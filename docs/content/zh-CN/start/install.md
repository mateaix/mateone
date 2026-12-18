# 在自己的电脑上启动 MateOne

只自己使用，不用装 Java、也不用配置数据库；要给整个团队开账号和共享额度，再按下面的 Docker 方式启动完整版。

[桌面应用](desktop.md) · [GitHub](https://github.com/mateai/mateone) · [Releases](https://github.com/mateai/mateone/releases)

## 启动工作台

### 自己先用起来（免 Java，15 秒启动）

执行安装命令并拉起个人工作台，对话、15 个本机编程 CLI、Ollama、Git 差异审阅和后台定时任务全部只跑在你自己的电脑上：

```bash
curl -fsSL https://raw.githubusercontent.com/mateai/mateone/main/scripts/install.sh | bash
mateone start --open
```

命令会自动打开 [http://127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local)，跳过登录直接进入工作台。

### 团队使用或容器部署（Docker Compose）

不想等本机编译，可以直接使用预构建镜像启动（支持 `mateone-rust + mateone-web` 免 Java 个人模式，或完整团队模式）：

```bash
cp .env.example .env
docker compose -f docker-compose.prebuilt.yml up -d
```

如果要从源码自行构建整套团队环境，在仓库根目录运行：

```bash
docker compose up --build -d
docker compose ps
```

执行完可在列表里看到 `postgres`、`mateone-java`、`mateone-rust` 和 `mateone-web`。打开 [http://127.0.0.1:3000](http://127.0.0.1:3000)，注册或登录账号；想先试用本机功能，可以点「跳过登录（本机模式）」。

![登录页。使用团队服务时，请先核对下方的远程 Java 后端配置。](../../../public/screens/zh-CN-login.png)

只在 Docker 里运行服务时，先选「设置 → 通用与外观 → 仅远程后端」。接着配置一个模型，发送一条「请回复收到」。看到完整回复，才说明从浏览器到模型的请求走通了。容器不包含模型权重，也不会自动挂载你的项目。

> 这套默认配置用于开发试用。不要把带默认凭证的数据库、执行服务或管理接口直接开放到公网。

## 接入本机项目

使用 `mateone start` 或桌面端时，本机引擎已经自动拉起。如果网页跑在 Docker 里、但想让它读取你电脑上的项目与 CLI，安装 Rust 后在仓库根目录运行以下命令并保持窗口打开：

```bash
cd rust
cargo run -p mateone-cli -- daemon --bridge-port 8081 --runtime-port 8082 --relay-port 8083 --mcp-port 8084
```

回到「通用与外观」，切换成混合模式并刷新。本机服务与容器默认统一使用 **8081–8084** 端口；使用 `mateone start` 改用其他端口时，工作台页面会自动识别新端口。新建对话，选一个熟悉的目录，用 `/files` 看看有没有项目的 README，看到了才适合把审查任务交给它。

## 停止和恢复

用 `mateone start` 启动时，在终端按 Ctrl + C 即可全部停止。用 Docker 启动的在仓库根目录运行 `docker compose stop` 停止、用 `docker compose start` 恢复。若第二天能聊天却看不到本机文件，先检查本地引擎终端是否还在运行。
