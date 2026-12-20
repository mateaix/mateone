# Changelog

All notable changes to MateOne will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0-SNAPSHOT] - Unreleased

### Added
- **Workspace & Composer UX**: Clipboard image paste/drag-drop upload with lightbox preview and multimodal dispatch, native + in-app project folder picker dialog, modular long-paste auto-collapse cards with preview modal, upgraded gallery image lightbox and Mermaid fullscreen lightbox, in-conversation find-in-page (`⌘F` / `Ctrl+F`), long user message auto-collapse, inline user message edit & resend, and searchable keyboard shortcuts cheat sheet (`⌘/` / `Ctrl+/`).

## [0.1.0] - 2026-12-20

### Added
- **Dual-Plane AI Workspace**: Initial formal release of MateOne combining the local Rust execution plane (`:8081` LLM Bridge, `:8082` Agent Runtime, `:8083` Relay, `:8084` MCP Gateway), optional Java 21 4-layer DDD control plane, React 19 UI, and Tauri v2 desktop wrapper.
- **Zero-Java Personal Mode (`mateone start`)**: Single-binary launcher serving the prebuilt Web UI alongside all 4 local Rust services (`:8081–:8084`), automatic `--open` browser launch into `/chat?mode=local`, `/__mateone_ports.json` and HTML port injection for custom ports, and strict `GET`/`HEAD` static handling.
- **15 Local CLI & ACP Peers**: `codex`, `claude-code`, `kimi-code`, `deepseek-harness`, `gemini-cli`, `opencode`, `taiyi`, `qwen-code`, `qoder`, `codebuddy`, `workbuddy`, `iflow`, `trae`, `cursor-agent`, and `pi` with Native Auth and local Rust Bridge (`:8081`) fallback.
- **Arena PK, Consensus Debate & Workspace UX**: Side-by-side model comparison, structured peer critique and verdict synthesis, companion `@` routing, SQLite FTS5 local memory, interactive Git Diff review, browser locale detection, parallel session background streaming with unread badges, queued follow-ups, preserved partial output on abort, context usage breakdown, quota auto-failover, and 5-locale UI (`en`, `zh-CN`, `ja`, `es`, `ko`).
- **Persistent Local Background Cron Scheduler**: Rust-backed scheduler (`~/.mateone/schedules.json`) with standard Vixie 5-field Cron semantics (including `DOM`/`DOW` OR rules and `5-7` Sunday ranges), bounded concurrent ticks, sandboxed shell + local CLI execution, per-schedule run retention (50 runs/schedule), and automatic hibernation after consecutive failures.
- **Formal Signed & Notarized Desktop Releases (`v0.1.0`)**:
  - macOS `aarch64` & `x64` `.dmg` signed with Developer ID Application, Hardened Runtime (`Entitlements.plist`), secure timestamp, and Apple notarization + stapled Gatekeeper tickets.
  - Windows `x64` NSIS installer (`MateOne_0.1.0_x64-setup.exe`).
  - Linux `x64` `.deb` and `.rpm` installers built inside an isolated Debian 12 / glibc 2.36 container (`apps/desktop/docker/Dockerfile.linux-builder`).
- **Release Engineering, Scripts & Docs**:
  - `scripts/desktop-release.sh`, `scripts/desktop-notarize-macos.sh`, `scripts/desktop-clean.sh`, and `scripts/desktop-publish-github.sh` (GitHub Releases + optional Gitee Release API v5 + multi-remote tag sync).
  - Curated release notes (`docs/releases/en/0.1.0.md`, `docs/releases/zh-CN/0.1.0.md`), `apps/desktop/PACKAGING.md`, `apps/desktop/CODESIGNING.md`, and `apps/desktop/.env.example`.
  - Cross-platform `scripts/install.sh` (with SHA-256 verification), `docker-compose.prebuilt.yml`, Nginx dynamic resolver, `scripts/doctor.sh`, `scripts/dev.sh`, `.env.example`, loopback/Tauri origin & optional `MATEONE_LOCAL_TOKEN` middleware, Java `SecurityConfigurationValidator`, Web `vitest` suite, and `.github/workflows/release.yml` safeguard preserving notarized desktop assets.
