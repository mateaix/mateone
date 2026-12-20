# Changelog

All notable changes to MateOne will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0-SNAPSHOT] - Unreleased

### Added
- **Workspace Composer & Multimodal Input**:
  - Clipboard image paste and drag-and-drop upload with gallery lightbox preview and multimodal dispatch; inline image annotation canvas (pen, rectangle, arrow) burning annotations straight back into the composer.
  - Native and in-app project folder picker dialog (`ProjectFolderDialog`), plus a quick workspace popover anchored on the folder pill for **Extra Dirs** multi-directory context, Git Worktree switching, and recent projects.
  - Voice input / dictation (`VoiceInputButton` with animated equalizer bars) inside both the composer and inline user message editor, with multi-locale speech recognition mapping and graceful permission/support notices.
  - Modular long-paste auto-collapse cards with preview/expand modal, composer prompt history navigation (`↑` / `↓`), and automatic chip detection for pasted local paths and session links.
- **Conversation Reading, Navigation & Review**:
  - Clickable local file link chips (`path:line:col`) with context menu, Inspector line jump, and Tauri desktop reveal-in-file-manager / open-in-editor actions.
  - Collapsible tool-call work-groups with payload inspection lightbox, sanitized inline SVG code-block preview reusing the fullscreen lightbox, and upgraded gallery image & Mermaid fullscreen lightboxes.
  - In-conversation find-in-page (`⌘F` / `Ctrl+F`), stream navigation chips (jump to previous user prompt & jump to bottom with new-content pulse), and interrupted-turn recovery banner.
  - Long user message auto-collapse, inline user message edit & resend, real-time pinned Plan/Todo progress bar, and interactive single/multi-select clarification question cards.
  - Multi-select message share export supporting Markdown copy/download and 2× HiDPI PNG share cards.
- **Unified 4-Way Multimodal Image Pipeline**:
  - Java `RustLlmBridgeAdapter` multimodal payloads and fallback sanitization in `SessionApplicationService` & Rust harness preview stripping.
  - Rust `llm-bridge` 4-way cross-protocol image translation across OpenAI Chat (`image_url`), OpenAI Responses (`input_image`), Anthropic (`image` base64), and Gemini (`inlineData`).
  - Native CLI image delivery: `codex` App Server `localImage` and `codex exec -i`, `opencode -f` with auto-injected `OPENCODE_CONFIG_CONTENT` image modalities, `aider --read`, and ACP `promptCapabilities.image`.
- **30 Local CLI Ecosystem & Deep Probing**:
  - Expanded local CLI registry from 15 to **30** peers (`aider`, `github-copilot`, `goose`, `amp`, `droid`, `cline`, `kiro`, `auggie`, `kilo`, `crush`, `vibe`, `openhands`, `rovo-dev`, `roo-code`, `plandex`), bringing ACP warm pools to **16**.
  - Added broken cross-architecture shim filtering, TOML/JSON/YAML configured model auto-detection, Aider banner noise filtering, Cline `say` JSON and Goose `message.content[]` parsers, ACP-only filter toggle, single & batch read-only quick tests, and package-manager-aware updater specs.
- **Pro Arena PK & Consensus Debate Polish**:
  - Quick matchup presets (`Local vs Cloud`, `Model vs CLI`, `CLI vs CLI`), `A ⇄ B` swap, full-chain Blind Mode (propagated through Round 2 critiques and Round 3 judge), inline Line-Diff view (`Only Differences` + expandable identical folds), Comparison Summary Strip (speed delta/multiplier, similarity %, tok/s, per-slot cost), Tie recording + ranked W-L-T Leaderboard popover, Copy/Download `.md` comparison report, and `Alt+B` / `Alt+D` shortcuts.
- **Personalization & Local Usage Analytics**:
  - Customizable sidebar navigation modal (`SidebarNavCustomizeModal`) with drag-and-drop and button reordering, pin to primary nav, move to More menu, show/hide toggles, and reset to defaults.
  - 12-week Usage Activity Heatmap with per-session incremental delta tracking, hover breakdown, active streak counter, and 7-day cadence bars inside Monitor (`ResourceMonitorPanel`).
  - Reading appearance popover (`AppearanceTuningPopover`) with chat text scale (`90%–125%`, `⌘-` / `⌘+` / `⌘0`) and user bubble styles (`Tinted` / `Outlined` / `Minimal`).
  - Searchable keyboard shortcuts cheat sheet (`⌘/` / `Ctrl+/`).

### Changed
- **Build & Release Engineering**:
  - Bumped repository version across Rust, Java, Web, Desktop, and dev scripts to `0.2.0-SNAPSHOT`.
  - Unified all 5 Java Maven POMs under CI-friendly `${revision}` with `flatten-maven-plugin:1.7.0` (with `.flattened-pom.xml` gitignored).
  - Added `--gitee-only` flag to `scripts/desktop-publish-github.sh` to create or update Gitee Releases independently without modifying GitHub Releases.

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
