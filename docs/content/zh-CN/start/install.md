# 在自己的电脑上启动 MateOne

只自己使用，不用装 Java、也不用配置数据库；要给整个团队开账号和共享额度，再按下面的 Docker 方式启动完整版。

[桌面应用](desktop.md) · [GitHub](https://github.com/mateaix/mateone) · [Releases](https://github.com/mateaix/mateone/releases)

## 启动工作台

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

保持终端运行。打开 [127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local)，[接入一个模型](../models/models.md)，不带附件发送「只回复 OK」。收到回复说明模型连接可用。本机 CLI 也可能把提示词和代码发送到云端。

### 使用已发布的安装包

macOS 或 Linux（x86_64、ARM64）用户请先在 Releases 确认有对应的 CLI 压缩包、`mateone-web-dist.tar.gz` 和 `SHA256SUMS.txt`。三者齐全时，检查安装脚本后在仓库根目录运行以下命令。缺少文件时使用上面的源码方式。

```bash
bash scripts/install.sh && "$HOME/.local/bin/mateone" start --open
```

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

执行完可在列表里看到 `postgres`、`mateone-java`、`mateone-rust` 和 `mateone-web`。打开 [http://127.0.0.1:3000](http://127.0.0.1:3000)，注册或登录账号；想先试用本机功能，可以点「跳过登录（本机模式）」。

![登录页。使用团队服务时，请先核对下方的远程 Java 后端配置。](../../../public/screens/zh-CN-login.webp)

只在 Docker 里运行服务时，先选「设置 → 通用与外观 → 仅远程后端」。接着配置一个模型，发送一条「请回复收到」。看到完整回复，才说明从浏览器到模型的请求走通了。容器不包含模型权重，也不会自动挂载你的项目。

> 这套默认配置用于开发试用。不要把带默认凭证的数据库、执行服务或管理接口直接开放到公网。

## 接入本机项目

同一台机器的 `8081–8084` 端口只能由一套引擎占用。Compose 已占用这些端口。要读取宿主机仓库，先用 `docker compose stop` 停止本机容器，再按上面的个人方式启动。混合模式可将团队后端部署到另一台机器，本机使用桌面引擎。先用 `/files` 确认能看到项目 README，再让助手修改代码。

## 停止和恢复

用 `mateone start` 启动时，在终端按 Ctrl + C 即可全部停止。用 Docker 启动的在仓库根目录运行 `docker compose stop` 停止、用 `docker compose start` 恢复。若第二天能聊天却看不到本机文件，先检查本地引擎终端是否还在运行。

**第二天怎么重新打开？** 源码版重新运行 `make start`。如果改过前端，先重新构建。已有 `dist/index.html` 时，Make 会复用它。

```bash
npm --prefix apps/web run build && make start
```
