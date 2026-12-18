# Changelog

All notable changes to MateOne will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Zero-Java Personal Mode (`mateone start`)**: Single-binary launcher serving the prebuilt Web UI alongside all 4 local Rust services (`:8081–:8084`), automatic `--open` browser launch into `/chat?mode=local`, `/__mateone_ports.json` and HTML port injection for custom ports, and strict `GET`/`HEAD` static handling.
- **Persistent Local Background Cron Scheduler**: Rust-backed scheduler (`~/.mateone/schedules.json`) with standard Vixie 5-field Cron semantics (including `DOM`/`DOW` OR rules and `5-7` Sunday ranges), bounded concurrent ticks, sandboxed shell + local CLI execution, per-schedule run retention (50 runs/schedule), and automatic hibernation after consecutive failures.
- **Zero-Build Distribution & Container DX**: Cross-platform `scripts/install.sh` (macOS Apple Silicon/Intel & Linux x86_64/ARM64 with SHA-256 verification), `docker-compose.prebuilt.yml`, Nginx dynamic resolver for Java-optional Compose startup, and automatic host Ollama/LM Studio discovery from containers.
- **First-Run & Workspace Experience**: Automatic browser locale detection on first visit, `?mode=local` instant personal mode entry, parallel session background streaming with unread completion badges, queued follow-ups while streaming, preserved partial output on abort, context usage breakdown, and quota auto-failover.
- **Unified Ports, Security & OSS Governance**: Unified `:8081–:8084` daemon/container defaults, dynamic `cwd` discovery, `scripts/doctor.sh`, `scripts/dev.sh`, `.env.example`, loopback/Tauri origin & optional `MATEONE_LOCAL_TOKEN` middleware, Java `SecurityConfigurationValidator`, Web `vitest` suite, and `.github/workflows/release.yml`.

## [0.1.0] - 2026-12-17

### Added
- Initial public release of MateOne dual-plane AI workspace (Rust local execution plane + Java 21 4-layer DDD control plane + React 19 UI + Tauri v2 desktop wrapper).
- 15 local CLI & ACP peers (`codex`, `claude-code`, `kimi-code`, `deepseek-harness`, `gemini-cli`, `opencode`, `taiyi`, `qwen-code`, `qoder`, `codebuddy`, `workbuddy`, `iflow`, `trae`, `cursor-agent`, `pi`) with Native Auth and local Rust Bridge (`:8081`) fallback.
- Arena PK & Consensus Debate, companion `@` routing, SQLite FTS5 local memory, interactive Git Diff review, and 5-locale UI (`en`, `zh-CN`, `ja`, `es`, `ko`).
