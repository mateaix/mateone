# MateOne 部署与本地开发指南

个人使用可以从源码启动，也可以安装已发布的二进制包。团队部署前先决定代码在哪台机器上执行。

## 一、选择运行环境

| 使用场景 | 启动方式 | 浏览器入口 |
| --- | --- | --- |
| 读取本机仓库、调用已安装的 CLI | `make start` | [个人工作台](http://127.0.0.1:5173/chat?mode=local) |
| 在容器内试用，已有可拉取的镜像 | `docker-compose.prebuilt.yml` | [容器工作台](http://127.0.0.1:3000) |
| 从源码构建团队环境 | `docker-compose.yml` | [团队工作台](http://127.0.0.1:3000) |
| 团队统一管理账号，成员在本机执行任务 | `docker-compose.backend.yml` 和桌面端 | [配置混合模式](content/zh-CN/start/settings.md) |

本机引擎和前两种 Compose 配置都使用宿主机的 `8081–8084`。同一台机器上切换方案前，先停止原来的进程或容器。容器默认看不到宿主机仓库。

## 二、启动与验收

### 方式 1 · 本机工作台

准备 Make、稳定版 Rust、Node.js 22.12+ 和 npm，在仓库根目录运行以下命令。

```bash
npm --prefix apps/web ci
make start
```

保持终端运行，打开上表中的个人工作台。首次启动会编译缺失的 Web 资源。如果修改过前端，运行 `npm --prefix apps/web run build` 更新已有产物，或改用 `make dev-local` 热更新。

安装预编译包的条件见[安装指南](content/zh-CN/start/install.md)。安装后 `mateone start --open` 会打开浏览器。关闭标签页后，本机定时任务仍依赖运行中的 Rust 进程。

另开终端检查模型桥接和文件服务，两个请求都应返回 HTTP 200。再发送一条不带附件的消息，验证模型连接。

```bash
curl -i http://127.0.0.1:8081/health
curl -i http://127.0.0.1:8082/health
```

### 方式 2 · 预构建容器快速启动（免本机编译）

以下容器命令适用于可信开发网络。先用 `test -f .env || cp .env.example .env` 创建缺失的配置文件，设置独立的 `POSTGRES_PASSWORD`、`MATEONE_JWT_SECRET` 和 `MATEONE_CRYPTO_KEY`。确认镜像仓库和版本可用后再启动。

只起**个人免 Java 容器版**（仅本地引擎 + Web）：

```bash
docker compose -f docker-compose.prebuilt.yml up -d mateone-rust mateone-web
# 打开 http://127.0.0.1:3000/chat?mode=local
```

起**完整团队版**（Postgres + Rust + Java + Web）：

```bash
docker compose -f docker-compose.prebuilt.yml up -d
# 若还需要顺便起一个容器内 Ollama：
docker compose -f docker-compose.prebuilt.yml --profile ollama up -d
```

使用同一份配置检查和停止服务。运行 `docker compose -f docker-compose.prebuilt.yml ps` 查看状态，运行 `docker compose -f docker-compose.prebuilt.yml stop` 停止服务。

### 方式 3 · 私有团队服务器 / 云端分离部署

#### 场景 A：全栈一体自托管（`docker-compose.yml`）
适合内网小团队自己构建并运行完整工作台：

```bash
test -f .env || cp .env.example .env
# 启动前修改 .env 中的 POSTGRES_PASSWORD / MATEONE_JWT_SECRET / MATEONE_CRYPTO_KEY
docker compose up --build -d
```

#### 场景 B：云端控台 + 本机桌面端混合部署（`docker-compose.backend.yml`）
只把登录、配额和审批放到云端服务器，代码和 CLI 留在员工自己电脑的桌面端里跑：

```bash
export POSTGRES_PASSWORD="请替换为高强度数据库密码"
export MATEONE_JWT_SECRET="请替换为至少32字节的随机JWT密钥"
export MATEONE_CRYPTO_KEY="请替换为32字节AES-256主密钥"
export MATEONE_CORS_ALLOWED_ORIGINS="https://your-web-domain.com,http://localhost:5173,tauri://localhost"

docker compose -f docker-compose.backend.yml up --build -d

# 如需在云端再附带一个无头 Rust 执行节点，加上 cloud-rust profile：
docker compose -f docker-compose.backend.yml --profile cloud-rust up --build -d
```

> **上线前提醒（v0.2.0）**：
> - Java 控制平面在生产/后端模式下启用了启动校验，使用默认弱密钥或未配置合规 `MATEONE_CORS_ALLOWED_ORIGINS` 会直接拒绝启动（Tauri 桌面端源 `tauri://localhost`、`http://tauri.localhost`、`https://tauri.localhost` 已自动放行）。
> - 公网或企业团队环境请设置 `MATEONE_LOCAL_SKIP_ENABLED=false`，禁用免登录 `local-skip` 接口；升级时 Java 控制平面会自动执行 **Flyway V1..V7 迁移**（含企业策略治理、共享记忆、流水线、审批卡、算力卸载与 V7 服务端聚合 ROI 遥测表）。
> - 完整版本变更与升级说明请见 [v0.2.0 发布说明](releases/zh-CN/0.2.0.md) 与 [CHANGELOG](../CHANGELOG.md)。

---

## 三、给贡献者与维护者：源码开发、打包与检查

### 1. 环境要求
- **Rust**（`stable` 1.95+）：编译 `rust/` 下的执行面（13 个 Crates）
- **Java JDK 21 + Maven 3.9+**（仅全栈联调团队后端时需要）：运行 `java/` 控制平面
- **Node.js 22.12+**：构建 `apps/web/`（React 19 + Vite 8）与 `docs/`
- **Python 3.10+**：运行仓库检查脚本

### 2. 一键检查与启动开发栈

```bash
make doctor     # 自检工具链、端口占用、本机 Ollama 与 30 个 CLI 状态
make dev        # 全栈联调（Rust :8081-8084 + Java :18080 + React :5173）
make dev-local  # 免 JDK 纯本地热更新开发（Rust + React :5173）
```

> 若手动分终端启动 `java/`，因为存在跨模块依赖，修改跨模块代码后需先运行 `mvn -DskipTests install` 再启动 `spring-boot:run`。

### 3. 桌面端打包与本地数据备份
- 桌面端使用和排查说明见 [桌面应用指南](content/zh-CN/start/desktop.md)，打包步骤见 [桌面打包](content/zh-CN/engineering/packaging.md)。
- 升级或迁移前请先按 [本地数据指南](content/zh-CN/engineering/storage.md) 备份 `~/.mateone/` 目录（内含 `local-workspace.json`、`memory.db` 与 `schedules.json`）。

### 4. 提交前常用验收与运维端点

```bash
make harness        # 秒级静态架构与多语言一致性检查
make harness-full   # 静态检查 + Rust 全测 + Java 全测 + 前端测试与打包
make oss-audit      # 开源合规与敏感信息扫描
```

- **Java 健康检查与指标**：`GET /actuator/health`、`GET /actuator/metrics`
- **Rust 服务健康与指标**：`GET http://127.0.0.1:8081/health`、`8082/health`、`8083/health`、`8084/health`，指标端口 `/metrics`
- **操作审计校验**：可通过 `/api/v1/audit/verify` 校对租户审计日志的 SHA-256 哈希链。
