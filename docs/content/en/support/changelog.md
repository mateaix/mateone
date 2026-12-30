# Changelog

Track formal MateOne releases, highlights, and upgrade notes. For complete commit-level history and downloadable installers, visit [GitHub Releases](https://github.com/mateaix/mateone/releases), [Gitee Releases](https://gitee.com/mateos/mateone/releases), or the repository [CHANGELOG.md](https://github.com/mateaix/mateone/blob/main/CHANGELOG.md).

## v0.3.3 — 2026-12-30

Full notes: [docs/releases/en/0.3.3.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.3.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.3.md)

- **Obsidian-Compatible Local Knowledge Vault**: Added `~/.mateone/vault/` bidirectional Markdown + `[[wikilink]]` graph sync, pre-write DLP scrubbing, hybrid retrieval (BM25 + Semantic + PPR + ACT-R + MMR), low-risk auto-evolution with conflict inbox, interactive graph view, SSH/DB auto-crystallization, and 3 new MCP tools (**`89`** total on `:8084/mcp`).
- **Native macOS CG/AX FFI & Structured MCP Summaries**: Reduced `computer_list_windows` from `20,000 ms` to **`21.3 ms`** (**`4.6 ms`** filtered), `computer_get_window_state` to **`15.5 ms`**, and `computer_status` to **`4.9 ms`**; added structured JSON summaries across 43 automation MCP tools.
- **SSH Ops Redesign & 7 Host Monitor Upgrades**: Host-centric progressive disclosure, 100%-width dual-pane SFTP with collapsible shared bottom terminal (`Ctrl+\``), single-pane default multi-terminal tabs, plus deduplicated monitor header, virtual mount filter, container logs/AI diagnosis, OS-smart log presets, service `Start`, probe loop fix, and 1-click connect.
- **Code & Git, Multi-DB & API Studio Deepening**: Added IDEA-grade global fuzzy search, code reader context menus & inline AI selection popover, collapsible worktrees & 180-line Diff windowing, Rust `spawn_blocking` + `porcelain=v2` (`git/context` `317 ms` → `194 ms`), status prefetch/dedup & `preferredFilePath`; enriched SQL console & AI ask-data; fixed API Studio `User-Agent`/`gzip`/Chrome cURL/`queryParams` (12/12 live APIs passed) and added colored foldable JSON viewer.
- **`UiWorkbenchShell` & Quiet Mineral & Ink Palette**: Unified full-bleed workbench headers and semantic tokens across all 5 themes, removing `#38bdf8` and unguarded light-mode `*-400`; rebuilt 5-language Diátaxis docs (236 pages).

## v0.3.2 — 2026-12-29

Full notes: [docs/releases/en/0.3.2.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.2.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.2.md)

- **Pure-Rust Code & Git Studio**: Virtualized Commit & Split/Unified Diff (right-click delete/`.gitignore`), SVG Git Log, multi-tab Code Reader (on-demand Blame, 8-tab LRU cap, right-click batch close), unified PR workbench, automatic refresh, and 14 OS right-click **Open With** file associations.
- **Pure-Rust Multi-Database & 3-Layer Security Audit**: Zero-OpenSSL PostgreSQL, MySQL, SQLite, ClickHouse, Redis, MSSQL, and MongoDB with auto-discovery, multi-tab SQL, virtualized grid, SVG ER diagram, health inspection, AST SQL guard, masking, TOCTOU approval tokens, SHA-256 hash-chained audit ledger, and 7 `db_*` MCP tools.
- **API & QA Studio, Containers/K8s & Unified Logs**: HTTP runner (`{{var}}`, assertions, cURL/OpenAPI import), HAR diff, PRD acceptance checklist, Docker/K8s overview, and unified logs center with TraceID search and AI attribution.
- **⌘K Offline DevToolkit**: Six zero-sidebar local tools (JWT, Cron, JSON Diff, Regex, Codec/Timestamp, Local Ports) with dock-pill minimize and embedded right-workbench fullscreen.
- **Artifacts 3D Studio & Status & Devices**: Sandboxed pure-Rust runtime, Three.js PBR 3D comment pins, and 11 `artifact_*` MCP tools (**86** total local MCP tools), plus SSE live device sync, QR pairing, WOL, and isolated terminals.
- **`/goal` Loop, UX & Performance**: Streamlined legacy standalone pages into Companions/Groups + `/goal` and embedded `/workflow`; added 4 permission modes, inbox triage fixes, force-quit auto-resume, Codex prewarm & live status, Office/PPTX preview/download, percent-decoded paths, Eye-Care Green theme, native PDF printing, and CJK-aware Markdown tables.

## v0.3.1 — 2026-12-27

Full notes: [docs/releases/en/0.3.1.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.1.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.1.md)

- **Cross-platform SSH & automated ops workbench (`/ssh`)**: Pure-Rust crates (zero C deps) with local SSH config sync, keyring/SSH Agent auth, JumpHost & port forwards, multi-tab/split WebGL terminal, dual-pane SFTP drag upload & LF/CRLF editor, high-risk guard with Adversarial Review gate, SQLite audit ledger, session replay, batch ops, and 13 `ssh_*` MCP tools.
- **Remote connection & home gateway**: Single-port Rust remote access engine for reaching a home machine's workspace and interactive terminal remotely, with pairing unlock gate, Wake-on-LAN (WOL), SSH peer keys, lock-free telemetry, zero-buffering proxy, and daemon autostart.
- **Browser automation (extension + isolated Chrome + 3-target router)**: Bundled MV3 extension (6-digit pairing, first-frame WS auth, domain policies, redirect block, tab redaction, safe upload, observability, quick clip) paired with an isolated Chrome CDP backend, automatic fallback, bare-URL normalization, and 18 `browser_*` MCP tools.
- **Computer Use & Android ADB automation**: Full 13-function driver parity across macOS, Windows, and Linux with visible app launching and localized aliases, window/AX inspection, desktop capture, pointer/keyboard sequences, safety guards, pause toggle, and Android ADB automation (18 `computer_*` + 7 `android_*` tools; 73 total local MCP tools).
- **Direct LLM MCP tool-calling loop**: Cloud, local, and BYOK direct chat paths now execute local MCP tools natively with streaming `tool_calls` assembly, `structuredContent` preference, large base64 stripping, and automatic fallback when tools are unsupported.
- **Cloud gateway, UI polish & dependency upgrades**: Improved cloud channel routing/aliases/discounts, left-rail source brand logos, 3-OS frameless titlebar/layout polish, starter-prompt truncation fix, scheduler P0 fixes, and full-stack dependency upgrades.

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

- **Upgrading from `v0.3.2` to `v0.3.3`**: Fully compatible with `~/.mateone/` local data; `~/.mateone/vault/` initializes automatically alongside existing SQLite memory, and `:8084/mcp` expands to **`89`** built-in tools.
- **Upgrading from `v0.3.0` to `v0.3.1`**: Bundle identifier and `~/.mateone/` local data remain compatible; on macOS, upgrading with the same Developer ID signing identity preserves Accessibility and Screen Recording permissions (TCC), and `chrome-extension/` is bundled inside app resources.
- **Upgrading from `v0.2.x` to `v0.3.0`**: Zero database breaking changes (Flyway stays on V1–V7); macOS and Windows desktop builds can upgrade in one click from **Settings → Desktop Updates** with Ed25519 signature verification (GitHub primary, Gitee mirror fallback).
- **Upgrading from `v0.1.0` to `v0.2.x`**: Because `v0.1.0` shipped without an embedded updater, run the latest installer directly over your existing installation once. Your app identifier and `~/.mateone/` data stay intact.
- **Desktop installers and checksums**: See the [Desktop app guide](../start/quickstart.md) for platform requirements, Gatekeeper verification, and updater mirrors.
- **Source and team setup**: Follow the [Installation guide](../start/quickstart.md) for local zero-Java startup or Docker Compose team deployment.
- **Building release artifacts**: Review [Desktop packaging](architecture-dev.md) for signing, notarization, and dual-remote release publishing workflows.
