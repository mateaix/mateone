# MateOne 部署与本地开发指南

这一页只按“你准备怎么用”分成两部分：**前半部分给准备上手或上线的人（从个人免安装最快试用，到团队 Docker 上线）**，**后半部分给拉源码改代码的开发者**。

---

## 一、快速选择你的上线方式

| 你的需求 | 推荐方案 | 需要提前准备什么 | 预计耗时 |
| --- | --- | --- | --- |
| **自己用：聊天、跑 15 个本机 CLI、看 Git Diff、本机定时任务** | `mateone start`（单二进制个人模式） | 无需装 JDK、Node 或数据库 | **~15 秒** |
| **自己用或团队试用，不想本机装编译工具** | `docker-compose.prebuilt.yml`（预构建镜像） | 安装好 Docker | **~30 秒** |
| **团队协作：多用户登录、共享额度、流程审批** | `docker-compose.yml`（全栈 Docker） | 安装好 Docker | 3–5 分钟 |
| **官网 SaaS + 桌面端混合架构（云端管账号，本机跑代码）** | `docker-compose.backend.yml` | Docker + 域名与强密钥 | 5 分钟 |

---

## 二、三种部署方式怎么跑

### 方式 1 · 个人电脑直接用（无需 Java、无需数据库）

下载预编译包并一键启动本地服务与 Web 工作台：

```bash
curl -fsSL https://raw.githubusercontent.com/mateai/mateone/main/scripts/install.sh | bash
mateone start --open
```

执行后会在终端打印入口地址 `http://127.0.0.1:5173/chat?mode=local` 并自动拉起浏览器：
- 所有本机服务统一使用默认端口 **`8081–8084`**（若端口冲突，可通过 `--bridge-port` / `--runtime-port` 等覆盖，工作台页面会自动识别新端口，不用手动改配置）；
- 纯本地定时任务由后台进程直接按 Cron 调度，持久化在 `~/.mateone/schedules.json`，**关掉浏览器页签照样按时运行**。

如果你已经克隆了源码，也可以一句启动个人模式：

```bash
make start
```

### 方式 2 · 预构建容器快速启动（免本机编译）

只起**个人免 Java 容器版**（仅本地引擎 + Web）：

```bash
docker compose -f docker-compose.prebuilt.yml up -d mateone-rust mateone-web
# 打开 http://127.0.0.1:3000/chat?mode=local
```

起**完整团队版**（Postgres + Rust + Java + Web）：

```bash
cp .env.example .env
docker compose -f docker-compose.prebuilt.yml up -d
# 若还需要顺便起一个容器内 Ollama：
docker compose -f docker-compose.prebuilt.yml --profile ollama up -d
```

> 容器内的 Rust 引擎会自动探测宿主机上的 Ollama（`host.docker.internal:11434`）与 LM Studio，不必手填宿主机内网 IP。

### 方式 3 · 私有团队服务器 / 云端分离部署

#### 场景 A：全栈一体自托管（`docker-compose.yml`）
适合内网小团队自己构建并运行完整工作台：

```bash
cp .env.example .env
# 建议修改 .env 中的 POSTGRES_PASSWORD / MATEONE_JWT_SECRET / MATEONE_CRYPTO_KEY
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

> **上线前提醒**：Java 控制平面在生产/后端模式下启用了启动校验，使用默认弱密钥或未配置合规 `MATEONE_CORS_ALLOWED_ORIGINS` 会直接拒绝启动。

---

## 三、给贡献者与维护者：源码开发、打包与检查

### 1. 环境要求
- **Rust**（`stable` 1.85+）：编译 `rust/` 下的执行面（13 个 Crates）
- **Java JDK 21 + Maven 3.9+**（仅全栈联调团队后端时需要）：运行 `java/` 控制平面
- **Node.js 20+ / 22+**：构建 `apps/web/`（React 19 + Vite 8）与 `docs/`
- **Python 3.10+**：运行仓库检查脚本

### 2. 一键检查与启动开发栈

```bash
make doctor     # 自检工具链、端口占用、本机 Ollama 与 15 个 CLI 状态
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
