# MateOne

[English](README.md) · **简体中文**

**MateOne** 是一个开源（Apache-2.0）的 **Rust + DDD Java + React 19** 多端高性能 AI Agent 平台，面向 **Cindy** 进行 **1:1 全功能对标复刻**，并在此基础上完成企业级二次升级。

## 技术栈与架构

- **Java 21 严格四层 DDD 控制平面（`java/`）**
  - **Spring Boot 4.2.0** + **Spring AI 2.1.0** + **AgentScope Java 2.0.3**（含 `agentscope-harness`）
  - **MyBatis-Plus 4（3.5.19）** + **Flyway（12.11）** + H2（零配置开发测试）/ PostgreSQL
  - 模块：`mateone-domain`（纯领域层）→ `mateone-application`（用例与端口）→ `mateone-infrastructure`（持久化、安全、Spring AI / AgentScope / Rust 适配器）→ `mateone-interfaces`（Web API）
- **多端高性能 Rust 执行平面（`rust/`）**
  - 目录结构与依赖倒置借鉴 `agent-desktop`，高性能集合/零拷贝/Profile 借鉴 `zed`：`collections`、`core`、`macos`、`windows`、`linux`、`mobile`、`ffi`（`cdylib`/`mateone.h`）、`wasm`
- **最新 React 19 多端前端（`apps/web/`）**
  - React 19 + Vite 8 + Tailwind CSS 4 + TypeScript，默认以 **English (`en`)** 为主语言并支持多语言切换（`en`/`zh-CN`/`ja`/`es`），原生支持 **Dark Mode** 暗黑模式。

## 快速验证

```bash
make test
```
