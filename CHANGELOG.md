# Changelog

All notable changes to MateOne are documented per version in dedicated Markdown files under `docs/releases/`.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased] (0.3.1-SNAPSHOT)

- **Fixed**: Constrained long companion starter-prompt chips inside `CompanionChatBanner`, `CompanionCreateModal`, and `BotSettingsDrawer` so they truncate with ellipses and full hover `title` instead of overflowing card borders (`3e9674b`).

## [0.3.0] - 2026-12-25

Full notes: [中文 (0.3.0.md)](docs/releases/zh-CN/0.3.0.md) · [English (0.3.0.md)](docs/releases/en/0.3.0.md)

- **Scenario Apps & 3D icons**: 11 built-in apps (including Blender 3D Studio), 3 combo kits, 32 sculpted 3D icons × 10 palettes, and `/app` conversational creation in real chat sessions.
- **Managed Projects & invisible local Git**: Disk auto-discovery, silent local snapshots, isolated Git worktree copies, clean-workspace snapshot diff fallback, and heavy 3D asset `.gitignore` rules.
- **Zero-terminal runner, zero-Cron schedules & built-in runtimes**: One-click Node / Python / static / Blender runner with graceful `SIGTERM` stop, preset-based project schedule card, and `brew`/`winget` runtime installer (`node`, `python3`, `uv`, `git`, `blender`).
- **Real MCP runtime & multimodal preview**: External `stdio`/`http`/`sse` MCP gateway with guided setup, bidirectional Apps ⇄ Plugins ⇄ Skills ⇄ MCP wiring, Three.js `.glb` 3D inspector, and 5-language Blender tutorial + v0.3.0 demo video.
- **Stability & fixes**: ACP tool-loop deduplication, pure-chat sandbox isolation, Magpie routing preference, schedule-concierge guard, `workingDir` sync fix, secret-placeholder cleanup, and test alignment (`14` plugins, `3,506` web locale keys).

## [0.2.1] - 2026-12-24

Full notes: [中文 (0.2.1.md)](docs/releases/zh-CN/0.2.1.md) · [English (0.2.1.md)](docs/releases/en/0.2.1.md)

- **Model picker & deliverables**: Dual-pane searchable model picker, reasoning effort bar, sandboxed HTML preview, Markdown/HTML/PDF deliverable cards, and next-step suggestions.
- **Skills, MCP playground & market**: Always-on capabilities popover, `SKILL.md` import/editing, live MCP tool playground, and 8 role packs with 1-click plugin install.
- **Parallel Squad & clean naming**: In-chat 2-role parallel Squad, `/teams` primary route (with `/orca` compatibility), and `team_*` / `plugin_*` MCP tool names.
- **Companions, group live process & low-res layout**: In-place creation modals, persistent history, live speaker timer/tool cards, abort persistence with real CLI cancellation, and `1024px–1279px` responsive fixes.

## [0.2.0] - 2026-12-22

Full notes: [中文 (0.2.0.md)](docs/releases/zh-CN/0.2.0.md) · [English (0.2.0.md)](docs/releases/en/0.2.0.md)

- **30 local CLIs & 4-way multimodal bridge**: 16 ACP warm pools, broken-shim filtering, batch probes, and OpenAI Chat ⇄ Responses ⇄ Anthropic ⇄ Gemini image translation.
- **Diff review, Arena Pro & 8 IM platforms**: Split/Unified Git Diff, collapsible code blocks, blind Arena with W-L-T leaderboard, visual Cron builder, and 8 branded IM connectors.
- **Signed desktop auto-updates**: Tauri v2 Ed25519-verified updates via GitHub Releases with Gitee fallback (`docs/releases/latest-gitee.json`).
- **Enterprise control plane**: Multi-tenant RBAC guards, Flyway V6/V7 persistence, authenticated SSE sync, outbound IM approvals, and async SSH / cloud sandbox offload.

## [0.1.0] - 2026-12-20

Full notes: [中文 (0.1.0.md)](docs/releases/zh-CN/0.1.0.md) · [English (0.1.0.md)](docs/releases/en/0.1.0.md)

- **Dual-plane workspace**: Initial formal release pairing the local Rust execution plane (`:8081–:8084`) with an optional Java 21 DDD control plane, React 19 UI, and Tauri v2 desktop app.
- **Zero-Java personal mode**: Single-binary launcher (`mateone start`) with 15 initial local CLI peers, Arena PK, SQLite FTS5 memory, Git Diff review, and 5-locale UI.
- **Local Cron scheduler & signed installers**: Persistent `~/.mateone/schedules.json` Cron scheduler and signed macOS / Windows / Linux installers.
