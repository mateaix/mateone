# Changelog

Track formal MateOne releases, highlights, and upgrade notes. For complete commit-level history and downloadable installers, visit [GitHub Releases](https://github.com/mateaix/mateone/releases), [Gitee Releases](https://gitee.com/mateos/mateone/releases), or the repository [CHANGELOG.md](https://github.com/mateaix/mateone/blob/main/CHANGELOG.md).

## v0.3.0 — 2026-12-25

Full notes: [docs/releases/en/0.3.0.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.0.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.0.md)

- **Scenario Apps & 3D icon system**: 11 built-in apps (including Blender 3D Studio), 3 combo kits, 32 sculpted 3D icons × 10 palettes, `/app` conversational creation in real chat sessions, and 1-click companion equipping.
- **Managed Projects & invisible local Git**: Dedicated folders with disk auto-discovery, silent local snapshots, isolated Git worktree copies with 1-click merge back, clean-workspace snapshot diff fallback, and heavy 3D asset `.gitignore` rules.
- **Zero-terminal runner, zero-Cron schedules & built-in runtimes**: Auto-detected Node / Python / static HTML / Blender runner with live logs and graceful `SIGTERM` stop, preset-based project schedule cards (`Daily 08:30`, `Daily 09:00`, `Weekdays 09:00`, `Hourly`), and `brew`/`winget` runtime installation (`Node.js`, `Python 3`, `uv / uvx`, `Git`, `Blender 3D`).
- **Real MCP runtime & multimodal 3D preview**: External `stdio`/`http`/`sse` MCP gateway aggregation with guided setup, bidirectional Apps ⇄ Plugins ⇄ Skills ⇄ MCP wiring, and native image + Three.js `.glb` 3D preview in the inspector.
- **CLI / ACP stability & test alignment**: Tool-loop deduplication, pure-chat sandbox isolation, Magpie routing preference, schedule-concierge guard, `workingDir` sync fix, secret-placeholder cleanup, and `MarketplaceControllerTest` (`14` plugins) alignment.

## v0.2.1 — 2026-12-24

Full notes: [docs/releases/en/0.2.1.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.2.1.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.2.1.md)

- **Dual-pane model picker, effort bar, and deliverables**: Added a searchable dual-pane model picker with ready-first CLI ordering and direct reasoning effort control, plus sandboxed HTML live preview, Markdown/HTML/PDF deliverable cards, sidebar outcome snippets, and post-turn next-step suggestions.
- **Proactive skills, MCP playground, and market loops**: Added the always-on capabilities popover, `SKILL.md` import/editing, and live MCP tool playground; upgraded Plugin and Agent Market details with 8 role packs, 1-click plugin install, and localized starter prompts.
- **In-chat parallel Squad and clean tool naming**: Launch a 2-role parallel Squad inside chat with automatic synthesis; renamed MCP tools to `team_*` and `plugin_*` and promoted `/teams` as the primary route (keeping `/orca` compatible).
- **Companions studio and persistent history**: Added in-place companion and group creation modals (1-sentence local AI draft, NFKC duplicate detection, Markdown preview/import), persistent canonical session auto-resume, dedicated companion history popover, live fallback model chips, plugin binding, named delete confirmation, and card pin toggle.
- **Group live process and execution hardening**: Added the live group speaker card (pulsing avatar, ticking timer, tool/reasoning status) and unified `@Mentions Only` notice; preserved companion identity on empty topics, fixed main-tab highlight, rendered real avatars in `@` mentions, added group auto-scroll, queue migration for new tasks, abort partial persistence, `Stopped` badges, and real CLI cancellation.
- **Low-resolution responsive layouts**: Optimized `1024px–1279px` layouts (sidebar expanded) across group chat, 7 master-detail views, card grids, and compact segmented tabs to eliminate squishing and clipping.

## v0.2.0 — 2026-12-22

Full notes: [docs/releases/en/0.2.0.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.2.0.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.2.0.md)

- **30 local CLIs and 4-way multimodal bridge**: Expanded local peer support to 30 coding CLIs (16 with ACP warm pools), added broken cross-architecture shim filtering, native system-instruction routing, and batch read-only quick tests. Rust `llm-bridge` now converts image payloads across OpenAI Chat, OpenAI Responses, Anthropic, and Gemini.
- **Coding review, diff, and chat polish**: Added Split and Unified Git Diff modes with file filtering and semantic light/dark tokens, auto-collapsing code blocks with terminal prefill, flattened tool-call summaries, rewind confirmation previews, multiline LaTeX rendering, real context usage ring, and per-message model attribution.
- **Pro Arena comparison**: Introduced quick matchup presets, side swap, full-chain Blind Mode, inline line-diff filtering, summary metrics strip, Tie tracking with W-L-T leaderboard, and Markdown report export.
- **8 IM platforms and visual automation**: Added official brand icons across Feishu/Lark, DingTalk, WeCom, WeChat (iLink), Slack, Telegram, Discord, and iMessage (macOS local), plus a visual Cron schedule builder, script-mode execution, and a global run history timeline.
- **Signed desktop auto-updater**: Integrated Tauri v2 Ed25519-verified updates with dual-source manifests (GitHub primary, Gitee mirror fallback) and a **Settings → Desktop Updates** panel across all five languages.
- **Enterprise control plane hardening**: Added automatic `refreshToken` renewal on `401`, multi-tenant RBAC guards, Flyway V6/V7 persistence (governance policies, shared org memory, approval cards, offload jobs, server-aggregated ROI ledger), authenticated SSE live sync, outbound IM approval dispatch, and async SSH / cloud sandbox compute offload.

## v0.1.0 — 2026-12-20

Full notes: [docs/releases/en/0.1.0.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.1.0.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.1.0.md)

- **Dual-plane workspace**: Initial formal release pairing the local Rust execution plane (`:8081–:8084`) with an optional Java 21 control plane, React 19 UI, and Tauri v2 desktop wrapper.
- **Zero-Java personal mode**: Single-binary launcher serving the Web UI and all four local Rust services with automatic browser launch and custom port injection.
- **15 initial local CLIs and Arena**: Built-in peer discovery, Arena side-by-side comparison, consensus debate, SQLite FTS5 local memory, interactive Git Diff review, parallel background streaming, and five-language UI.
- **Persistent local Cron scheduler**: Rust-backed scheduler (`~/.mateone/schedules.json`) with standard 5-field Cron rules, bounded concurrency, run retention, and failure hibernation.
- **Signed desktop releases**: Developer ID signed and Apple notarized macOS (Apple Silicon and Intel) installers, Windows x64 NSIS installer, and Linux x64 `.deb` / `.rpm` packages.

## Upgrade & Downloads

- **Upgrading from `v0.2.x` to `v0.3.0`**: Zero database breaking changes (Flyway stays on V1–V7); macOS and Windows desktop builds can upgrade in one click from **Settings → Desktop Updates** with Ed25519 signature verification (GitHub primary, Gitee mirror fallback).
- **Upgrading from `v0.1.0` to `v0.2.x`**: Because `v0.1.0` shipped without an embedded updater, run the latest installer directly over your existing installation once. Your app identifier and `~/.mateone/` data stay intact.
- **Desktop installers and checksums**: See the [Desktop app guide](../start/desktop.md) for platform requirements, Gatekeeper verification, and updater mirrors.
- **Source and team setup**: Follow the [Installation guide](../start/install.md) for local zero-Java startup or Docker Compose team deployment.
- **Building release artifacts**: Review [Desktop packaging](../engineering/packaging.md) for signing, notarization, and dual-remote release publishing workflows.
