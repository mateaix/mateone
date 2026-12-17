# Changelog

All notable changes to MateOne will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Unified local Rust daemon and container default ports (`8081–8084`) with `MATEONE_*_PORT` env overrides.
- Dynamic workspace `cwd` reporting in `GET /health` with first-run frontend auto-discovery.
- Environment preflight script (`scripts/doctor.sh`), one-command dev launcher (`scripts/dev.sh`, `make dev`, `make dev-local`), and `.env.example`.
- Loopback/Tauri CORS origin allowlist and optional `MATEONE_LOCAL_TOKEN` authentication middleware across all 4 local Rust HTTP servers.
- Production/backend startup fail-fast secret validator (`SecurityConfigurationValidator`) in Java control plane.
- Automated `vitest` unit test suite for core Web workspace, routing, trigger, and 5-locale i18n parity logic.
- Open-source governance templates (`.github/ISSUE_TEMPLATE/`, PR template, Code of Conduct) and tag-driven `.github/workflows/release.yml`.

## [0.1.0] - 2026-12-17

### Added
- Initial public release of MateOne dual-plane AI workspace (Rust local execution plane + Java 21 4-layer DDD control plane + React 19 UI + Tauri v2 desktop wrapper).
- Multi-CLI & ACP orchestration (`codex`, `claude-code`, `kimi-code`, `deepseek-harness`, `gemini-cli`, `opencode`, `taiyi`, `qwen-code`, `qoder`, `codebuddy`, `workbuddy`, `cursor-agent`) with Native Auth and local Rust Bridge (`:8081`) fallback.
- Arena PK & Consensus Debate, companion `@` routing, SQLite FTS5 local memory, interactive Git Diff review, and 5-locale UI (`en`, `zh-CN`, `ja`, `es`, `ko`).
