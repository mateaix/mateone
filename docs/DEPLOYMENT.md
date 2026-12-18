# MateOne 部署、桌面端与工程护栏运维指南

本文档覆盖 **本地全栈开发启动**、**Tauri v2 桌面端开发与打包**、**Docker 全栈与云端分离 SaaS 部署**，以及 **`.harness` 自动化门禁与可观测性端点**。

---

## 一、环境前置要求

| 组件 | 最低/推荐版本 | 说明 |
| --- | --- | --- |
| **Rust Toolchain** | `stable` (`rustc` + `cargo`) | 编译 `rust/` Workspace（13 个 Crates） |
| **Java JDK & Maven** | **JDK 21** + Maven `3.9+` | 运行 `java/` 严格四层 DDD 控制平面 |
| **Node.js & npm** | Node `20+` / `22+` | 构建 `apps/web/` React 19 + Vite 8 工作台 |
| **Python** | Python `3.10+` | 运行 `.harness/verify.py` 与架构检查脚本 |
| **本地推理 / CLI（可选）** | Ollama / Magpie / LM Studio，及 12 大 CLI 任意组合 | 用于本地免费引擎与 CLI 实时协同 |

---

## 二、本地开发模式（零配置 H2 数据库 + Rust 四合一守护进程）

### 1. 一键环境自检与一键启动（推荐）

```bash
# 一键个人免 Java 快速启动（推荐个人用户）
curl -fsSL https://raw.githubusercontent.com/mateai/mateone/main/scripts/install.sh | bash
mateone start --open
# 或从源码一键构建静态前端并启动：
make start

# 检查本地工具链、端口占用与本机 Ollama / CLI 对端状态
make doctor

# 全栈联调一键拉起（Rust 8081-8084 + Java 18080 + React Web 5173）
make dev

# 仅使用本地工作台（无需安装 JDK / Maven，仅启动 Rust + Web，含本地持久化 Cron 后台调度）
make dev-local
```

### 2. 手动启动 Rust 统一守护进程
默认统一端口为 `8081–8084`（本地开发与容器默认一致，亦可通过 `--bridge-port` / `MATEONE_*_PORT` 覆盖）：

```bash
cd rust
cargo run -p mateone-cli -- daemon
```

验证健康检查：
```bash
curl -s http://127.0.0.1:8081/health
curl -s http://127.0.0.1:8082/health
curl -s http://127.0.0.1:8082/v1/harnesses/local-cli | head -n 40
```

### 3. 手动启动 Java 21 DDD 控制平面
> **重要经验提示**：因为 `java/` 采用四模块结构（`mateone-domain`、`mateone-application`、`mateone-infrastructure`、`mateone-interfaces`），每次修改跨模块代码后，**必须先执行 `mvn -DskipTests install`** 更新本地 Maven 仓库，否则 `spring-boot:run` 可能加载旧版 JAR。

```bash
cd java
mvn -DskipTests install
SERVER_PORT=18080 MATEONE_DEPLOYMENT_MODE=backend mvn -pl mateone-interfaces spring-boot:run
```

### 4. 手动启动 React 19 Web 工作台

```bash
VITE_API_TARGET=http://127.0.0.1:18080 npm --prefix apps/web run dev -- --host 127.0.0.1 --port 5173
```

打开浏览器访问 `http://127.0.0.1:5173/chat`。Vite 会自动将 `/api/*` 请求代理到 `127.0.0.1:18080`，而前端 `localRuntime.ts` 会在用户允许下按 Hybrid 模式直接访问本地 Rust `8081–8084` 执行本地代码与 CLI 任务。

---

## 三、Tauri v2 桌面端（`apps/desktop/`）

首次运行请看[桌面应用](content/zh-CN/start/desktop.md)。分发给其他用户时，按[桌面打包](content/zh-CN/engineering/packaging.md)编译同架构的 Rust 引擎、放入 Tauri 的 binaries 目录，再选择安装包格式。

示例命令指定了 `--target`，请到 `apps/desktop/src-tauri/target/<目标平台>/release/bundle/` 取包。安装后按[技术架构](content/zh-CN/engineering/architecture.md)逐项检查四个服务。升级已有环境前先[备份本地数据](content/zh-CN/engineering/storage.md)。

---

## 四、容器化部署：全栈一体 vs. 云端 SaaS 控制面分离

### 场景 A：全栈 Docker Compose 一体部署（`docker-compose.yml`）
适用于私有团队服务器，一键拉起 `postgres:16-alpine`、`mateone-rust`（`:8081-8084`）、`mateone-java`（`:8080`）与 `mateone-web`（`:3000`）：

```bash
cp .env.example .env
# 按需修改 .env 中的 POSTGRES_PASSWORD / MATEONE_JWT_SECRET / MATEONE_CRYPTO_KEY
docker compose up --build -d
```

### 场景 B：云端 SaaS 控制面分离部署（`docker-compose.backend.yml`）
适用于官网提供 SaaS 登录与云端额度池，用户使用本机桌面端接入的 **Hybrid 混合双平面架构**：

```bash
export POSTGRES_PASSWORD="请替换为高强度数据库密码"
export MATEONE_JWT_SECRET="请替换为至少32字节的随机JWT密钥"
export MATEONE_CRYPTO_KEY="请替换为32字节AES-256主密钥"
export MATEONE_CORS_ALLOWED_ORIGINS="https://your-web-domain.com,http://localhost:5173,tauri://localhost"

# 仅部署 PostgreSQL + Java 控制平面（推荐 Hybrid 场景）
docker compose -f docker-compose.backend.yml up --build -d

# 如需同时在云端托管一份无桌面无头 Rust 执行节点，启用 cloud-rust profile：
docker compose -f docker-compose.backend.yml --profile cloud-rust up --build -d
```

> **安全提醒**：生产上线前务必覆盖 `docker-compose.backend.yml` 中的 `POSTGRES_PASSWORD`、`MATEONE_JWT_SECRET` 与 `MATEONE_CRYPTO_KEY` 默认开发值，并按最小原则收紧 `MATEONE_CORS_ALLOWED_ORIGINS`。

---

## 五、`.harness` 工程宪法与可观测性

### 1. 常用自动化验证命令

```bash
# 1. 静态门禁（毫秒~秒级）：架构隔离 + 依赖倒置 + 0 原生 <select> + 目录同步 + Flyway + Clean-room 纯净性
make harness
# 等价于: python3 .harness/verify.py --static

# 2. 运行态基准门禁：静态门禁 + 活体服务延迟 & 12 大 CLI 探测 SLO 压测
make harness-bench

# 3. 全量预提交门禁：静态门禁 + Rust 全量测试 + Java 全量 Maven 测试 + Web 构建耗时验收
make harness-full

# 4. 一键全测试（架构门禁 + Rust + Java + Web Build）
make test
```

### 2. 可观测性与企业运维端点
- **Java 控制平面健康与指标**：`GET /actuator/health`、`GET /actuator/info`、`GET /actuator/metrics`
- **Rust 服务指标**：`http://127.0.0.1:8081/metrics`（`mateone-llm-bridge`）与 `http://127.0.0.1:8084/metrics`（`mateone-mcp-gateway`）
- **分布式链路与安全审计**：HTTP 响应自动透传 W3C `traceparent` 与限流头 `X-RateLimit-Remaining`；可通过 `/api/v1/audit/verify` 校验整个租户操作日志的 SHA-256 防篡改哈希链。
