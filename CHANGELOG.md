# Changelog

All notable changes to MateOne are documented per version in dedicated Markdown files under `docs/releases/`.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased] (0.3.4-SNAPSHOT)

_Next development cycle._

## [0.3.3] - 2026-12-30

Release notes: [中文 (0.3.3.md)](docs/releases/zh-CN/0.3.3.md) · [English (0.3.3.md)](docs/releases/en/0.3.3.md)

- **Obsidian-Compatible Local Knowledge Vault (`~/.mateone/vault/`)**: Added bidirectional Markdown + YAML Frontmatter + `[[wikilink]]` knowledge graph (`ssh_host`, `database`, `repo_module`, `runbook`, `incident`), pre-write DLP scrubbing, hybrid retrieval (**BM25 + Semantic + PPR + ACT-R decay + MMR** returning L0/L1 context), automatic low-risk field evolution with high-risk contradiction queue in `inbox/`, interactive `MemoryGraphCanvas` & `MemoryRetrievePanel`, automatic SSH/DB crystallization, Codex loopback MCP auto-approval, **3 new MCP tools** (`memory_evolve`, `memory_feedback`, `memory_vault_sync`; total `:8084/mcp` tools now **`89`**), and 200-round E2E regression (`memory_vault_200_rounds_e2e.rs`).
- **Native macOS CG/AX FFI & Structured MCP Summaries**: Replaced `osascript`/AppleScript subprocesses with native Rust CoreGraphics & ApplicationServices FFI (`computer_list_windows`: `20,000 ms` → **`21.3 ms`** / **`4.6 ms`** filtered; `computer_get_window_state`: `1,686 ms` → **`15.5 ms`**; `computer_status`: `119.7 ms` → **`4.9 ms`**) and added structured JSON summaries (`McpToolCallResult::with_json_summary`) across **43** automation MCP tools (`computer_*` 18, `browser_*` 18, `android_*` 7).
- **SSH Ops Redesign, Dual-Pane SFTP & 7 Host Monitor Upgrades**: Reorganized `/ssh` with host-centric progressive disclosure, true 100%-width dual-pane SFTP with collapsible/resizable bottom-docked shared terminal (`Ctrl+\`` without unmounting PTY), single-pane default multi-terminal tabs (split guarded behind `≥2` tabs, Pane 1 left order, synced breadcrumb), and 7 Host Monitor upgrades (deduplicated host bar, virtual mount filter, interactive Docker container `View Logs` / `AI Diagnose`, OS-smart log presets, service `Start` + quick chips, probe loop fix, load health tone & 1-click connect CTA).
- **Code & Git, Multi-DB & API Studio Deepening**: Added IDEA-grade global fuzzy file/symbol search (`Shift+Shift` / `CodeGlobalSearchModal`), Code Reader tree & editor context menus (copy relative/absolute path & line), inline code-selection AI popover, and horizontal diff/code scrolling; eliminated large-worktree lag (`matehive` 93 worktrees collapsed behind toggle + filter, `InteractiveDiffReviewer` 180-line windowing, Rust `spawn_blocking` + 2-spawn `porcelain=v2` cutting `git/context` from `317 ms` → `194 ms` + `512 KiB` diff cap, Git Studio status prefetch/dedup & `preferredFilePath` targeting). Enriched multi-DB pure-Rust drivers, syntax-highlighted SQL editor, quick `Data / Schema` SQL console refinement, and AI ask-data integration. Fixed API Studio default `User-Agent`, `reqwest` `gzip`/`deflate` auto-decompression, Chrome cURL `-b`/`-A`/`--compressed`, controlled `queryParams`/env editor (verified 12/12 on real online APIs), colored JSON highlighter with fold/search/format, and response text selection AI analysis.
- **Reusable `UiWorkbenchShell` & Quiet Mineral & Ink Color System**: Extracted `UiWorkbenchShell` aligning full-bleed top chrome across Code & Git, Database, SSH Ops, API Studio, and Artifacts; unified `--mo-tone-*` and `--mo-chip-*` semantic tokens across all 5 theme presets (Light, Dark, Eye-Care Green, Midnight OLED, High Contrast Dark), eliminating low-contrast `#38bdf8` and unguarded `*-400` in light mode, and synced `docs/` + `docs/UI_DESIGN_SPEC.md`.
- **5-Language Diátaxis Documentation Architecture**: Rebuilt `one.mate.vip` into 6 Diátaxis groups across `zh-CN`, `en`, `ja`, `es`, and `ko` (**236** prerendered HTML pages + **115** redirect stubs) styled with the Quiet Mineral & Ink palette.

## [0.3.2] - 2026-12-29

Release notes: [中文 (0.3.2.md)](docs/releases/zh-CN/0.3.2.md) · [English (0.3.2.md)](docs/releases/en/0.3.2.md)

- **Pure-Rust Code & Git Workbench (`/git` / `/code`)**: Added `mateone-git-studio` crate and `/v1/git-studio/**` HTTP APIs delivering an IDE-free 4-tab workbench: **Commit** (IDEA-style changelist, dual Side-by-Side/Unified Diff, hunk stage/unstage/discard, stash/fetch, AI commit-draft & review), **Git Log** (colored SVG commit topology graph, branch/author/path filtering, cherry-pick/revert), **Code Reader** (lazy directory tree, multi-tab GPU-virtualized viewer, on-demand Blame gutter, Quick Open `⌘P`, Repo Search `⌘⇧F`, In-File Find `⌘F`, Symbol Outline `⌘⇧O`, inline edit/save), and **Unified PR Workbench** (GitHub/GitLab/Gitee list/detail/create/comment/merge/checkout). Integrated chat code blocks and PR links directly into the workbench.
- **Pure-Rust Multi-Database Workbench & 3-Layer Security Audit (`/database`)**: Added zero-OpenSSL drivers for **PostgreSQL, MySQL, SQLite, ClickHouse, Redis, MSSQL, and MongoDB** with auto-discovery (URL / JDBC / `.env` / `docker-compose`), SSH tunneling, persistent multi-tab SQL console, virtualized result grid, CSV/JSON/`INSERT SQL` export, interactive SVG ER diagram, health inspection engine, 3 DB workflows, AST SQL guard, 3-layer anti-bypass masking, TOCTOU approval tokens, SQLite path guard, SHA-256 hash-chained audit ledger, and **7 `db_*` MCP tools** (opaque dark/light theme surface & icons).
- **API & QA Studio (`/api-studio`), Containers/K8s & Unified Logs (`/ssh`)**: Added pure-Rust `server_workbench.rs` HTTP runner (`{{var}}`, 2 MiB cap, 4 assertion types, sensitive header redaction, `0600` persistence), multiline cURL & OpenAPI 3.x import, HAR capture diff/replay, PRD AC checklist export, Docker/Compose/K8s read-only overview (strict regex validation, zero `sh -c`), and Unified Logs Center (Docker, K8s, DB audit, safe local `.log`/`.jsonl`, TraceID filter & AI attribution).
- **⌘K Offline DevToolkit & Embedded Fullscreen**: Zero-sidebar offline toolkit (JWT Decoder, Cron Preview, JSON Diff, Regex Tester, Codec/Timestamp Converter, Local Ports scan/guarded release) with drag, minimize dock pill, and **native embedded right-hand workbench fullscreen** (auto-minimizes on sidebar navigation).
- **Status & Devices (`/devices`) & Home Gateway Upgrades**: Added Status & Devices popover & master-detail modal, SSE live sync, priority grouping, SVG connection graph, QR pairing, per-peer MAC/WOL, fleet version matrix, and isolated per-peer terminals.
- **`/goal` Autonomous Loop & Embedded Deterministic Workflows**: Streamlined legacy standalone team/goal pages into Companions/Groups plus session-bound `/goal` (backoff recovery, waiting safety net, summary UI) and embedded pure-Rust deterministic workflows directly into Apps, Plugins, and `/workflow`.
- **Context Menus, OS Right-Click Open With & Auto-Refresh**: Added reusable portal `UiContextMenu` for Code Reader tabs (close/others/left/right/all) and pending Commit rows (discard/delete/`.gitignore`/reveal with confirmation); registered 14 desktop file-association groups for OS right-click **Open With → MateOne** (single-instance lock forwarder + UTF-8 percent decode); added unified `refreshRevision` + passive focus/tab sync with immediate Rust cache invalidation.
- **Inbox Triage, Force-Quit Auto-Resume & Codex CLI Prewarm**: Fixed blank workspace remounts and parsed pasted text chips in Inbox; auto-resumes interrupted tasks after force-quit with fast cold start; added Codex `app-server` prewarm pool (`600s` TTL, `POST /v1/cli/codex/prewarm`), live lifecycle phase bar, rolling command output tail, and calm amber badges for recovered retries.
- **Artifacts Studio & Three.js PBR 3D Blender Studio (`/artifacts`)**: Added `mateone-artifact-engine` crate, sandboxed `/a/{ref}/` runtime, 11 `artifact_*` MCP tools (total `:8084/mcp` tools now **`86`**), version diff/rollback, Blender 3D compilation pipeline, spatial 3D comment pins (`camelCase` anchors), and native Tauri `open_external_url`.
- **Permission Modes, Binary Previews & CJK-Aware Tables**: Added `default` / `auto` / `bypassPermissions` / `plan` composer modes backed by Rust `auto_reviewer` across CLI/ACP/MCP; supported Office/PPTX binary preview/download (RFC 5987 UTF-8 `download=true`) and percent-decoded non-ASCII Markdown paths; added **CJK-aware Markdown table column sizing** with edge scroll fades, fullscreen modal, and auto-resetting TSV copy.
- **Theme, Reading Scale, Framework Loader & Deliverable Export**: Added Eye-Care Green (`护眼绿`) theme preset, moved Projects / Code & Git / Database / API Studio / Artifacts into the **More** menu by default, fixed reading font-scale (`90%–125%`) to apply directly to Markdown prose, headings, tables, and code blocks, extracted unified `UiProcessLoader` / `UiBrandMark` components, upgraded standalone HTML export to full GFM Markdown, and replaced broken hidden-iframe printing with top-level `#mo-print-sheet` + Tauri native `desktop_print_webview` (`core:webview:allow-print`).
- **Full-Stack Performance Engineering**: Virtualized giant-repo changelists and bounded branch/index queries (`orca` `49.7k` files / `29.5k` refs / `7,976` changes); switched Rust file reads and untracked diffs to bounded `File::take` inside `spawn_blocking`, `STATUS_CACHE` to zero-copy `Arc`, non-git fallback search to `spawn_blocking`, and PR caches to bounded LRU/TTL eviction (`64` max); lazy-loaded `es`/`ja`/`ko` locales, replaced full `rehype-highlight`/`lowlight` with shared core `highlight.js`, gated math AST plugins, and added Vite 8 Rolldown vendor splitting — shrinking main chunk `index-*.js` from **`3,881 kB` → `1,754 kB` (−54.8% raw, −56.8% gzip)**. Added chat `content-visibility: auto`, `rAF`-throttled scroll scanning, idle polling cleanup, and an `8`-tab Code Reader LRU payload budget. Details in [docs/performance/GIT_STUDIO_AND_WEB_PERF.md](docs/performance/GIT_STUDIO_AND_WEB_PERF.md).

## [0.3.1] - 2026-12-27

Full notes: [中文 (0.3.1.md)](docs/releases/zh-CN/0.3.1.md) · [English (0.3.1.md)](docs/releases/en/0.3.1.md)

- **SSH & Automated Ops Workbench (`/ssh`)**: Pure-Rust crates (`ssh-core` / `ssh-audit` / `ssh-agent-tools` / `ops-platform`), `~/.ssh/config` auto-sync, OS keyring & SSH Agent auth, JumpHost & port forwards, multi-tab/split `xterm.js` WebGL terminal (`8–16ms` micro-batched streaming, Tauri `Channel` + WS), dual-pane SFTP uploader & LF/CRLF editor, high-risk guard with **Adversarial Review** TOCTOU gate, SQLite audit ledger, NDJSON replay, batch ops, and 13 `ssh_*` MCP tools.
- **Remote Connection & Home Gateway**: Single-port Rust remote access engine with pairing unlock gate, Wake-on-LAN (WOL), SSH peer key distribution, lock-free telemetry, zero-buffering proxy, daemon autostart, and stress test report (`docs/performance/REMOTE_ACCESS_STRESS_TEST.md`).
- **Browser Use (MV3 Extension + Isolated Chrome)**: Bundled `apps/chrome-extension` with 6-digit pairing, WS first-frame auth, domain policy & redirect blocking, tab redaction, stale-ref guards, waits, safe uploads, console/network/dialog observability, quick-clip context menus, isolated Chrome CDP backend, bare-URL normalization, automatic `sidebar`/disconnected `my_browser` fallback, and 18 `browser_*` MCP tools.
- **Computer Use & Android ADB**: Full macOS / Windows / Linux 13-fn driver parity, visible app launching with localized aliases (`计算器` → `Calculator` / `calc` / `gnome-calculator`), AX inspection, desktop capture, pointer/keyboard sequences, safety guards (host refusal, hotkey block, password-field refusal, stale snapshot check), Android ADB UI summaries, and 25 MCP tools (73 total on `:8084/mcp`).
- **Direct LLM MCP Tool-Calling Loop**: Added `mcpToolLoop.ts` across Cloud (`/v1/chat/completions`), Local, and BYOK turns with fragmented SSE `tool_calls` assembly, MCP `structuredContent` preference, large base64 stripping, live tool cards, and `ToolsUnsupportedError` fallback.
- **Cloud Gateway, UI Polish & Dependencies**: Improved cloud channel routing/aliases/discounts, left-rail model source logos, frameless desktop titlebar/layout polish, companion starter-prompt truncation (`3e9674b`), scheduler P0 fixes, and Web/Docs/Java/Rust/Docker/CI dependency upgrades.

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
