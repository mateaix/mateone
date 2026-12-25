# Changelog

All notable changes to MateOne will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Scenario Apps Channel (`/apps`), Managed Projects (`/projects`) & 3D Icon System (`0.3.0-SNAPSHOT`)**:
  - Added `/apps` with **10 built-in scenario apps** (`短视频创作`, `产品经理`, `项目经理`, `全栈开发`, `质量测试`, `销售增长`, `财务分析`, `专业文档`, `Excel 表格分析`, `PPT 演示设计`), **3 curated combos** (`产品上线一条龙`, `方案汇报套装`, `经营复盘分析`), 1-click launch into `/chat`, and companion equipping.
  - Added reusable **32-icon × 10-jewel-color 3D icon library**, color-switchable 3D `ComboGroupBadge`, and conversational custom app creation inside real `/chat` sessions via `/app` and live `<AppDraftChatCard />` (`mateone-app` blocks).
  - Added `/projects` with dedicated local project folders, invisible local Git initialization, milestone snapshots, diff inspection, and safe rollback.
- **Structured Cross-CLI Error Classification & Benchmarks Documentation**:
  - Added `[CLI_RATE_LIMITED]`, `[CLI_MODEL_UNAVAILABLE]`, and `[CLI_UPSTREAM_UNREACHABLE]` error classifications in Rust `agent-runtime` with localized badges and recovery actions across all 5 languages (`3361` web keys each).
  - Documented verified real-world scenario capabilities, Kimi Code / Codex test timings, solved interruption root causes, and follow-up backlog items in `docs/USER_GUIDE.md` and `docs/CLI_AND_BRIDGE.md`.

### Fixed
- **Cross-CLI Stability, Speed & Precision (`kimi-code` / 15 ACP CLIs / Codex)**:
  - **False `ToolLoopDetector` Aborts Eliminated**: Deduplicated `ToolLoopDetector::observe` by `tool_call_id` and suppressed duplicate ACP `tool_call_update` frames so long streaming `Write` tool calls (verified with a 15.5 KB HTML disk write + Node check) no longer abort prematurely.
  - **Pure-Chat Sandbox Isolation & Inline Delivery**: Isolated empty/`.` `cwd` CLI turns into `~/.mateone/pure-chat-sandbox`, skipped pre-turn Git snapshots, and instructed CLIs to output code, HTML prototypes, and documents inline instead of scanning repos or writing stray files.
  - **ACP `system_prompt` Wiring, Auto-Respawn & Error `data` Extraction**: Prepended `system_prompt` on fresh ACP sessions (preserving playbooks/personas/pure-chat rules across all 15 ACP CLIs), auto-respawned stale pooled ACP workers once on non-auth session-open failures, and preserved JSON-RPC `error.data` details.
  - **Magpie-First Bridge Routing & Truthful Model Attribution**: Updated `llm-bridge` `select_local_chat_model` to prefer fast balanced Magpie models (e.g. `codex/gpt-6.2-sol`) over slow local Ollama when both are available (PRD `~150s → 24–30s`, HTML prototype `>193s → 38–87s`), and resolved actual `resolved_model` in Bridge mode instead of stale native aliases like `Kimi K2.5`.
  - **Composer Chips, Retry Recovery & Stream Hygiene**: Unified 3D app/combo/`/app` icons and jewel tints on composer chips with bidirectional `×` ↔ `清空` sync; preserved active chips on retry with 1-click auto-retry on `改用 Bridge 代理模式`; updated outdated `设置 -> CLI 引擎` auth guidance; eliminated raw JSON leaks and 3× duplicate tool lines; stripped inline Markdown `**` from `PinnedPlanTodoBar`, scoped checklists to the latest assistant message, stopped post-turn spinner, and removed the duplicate floating jump pill.

## [0.2.1] - 2026-12-24

### Added
- **Unified Model Picker, Effort Control & Deliverables**:
  - Dual-pane searchable **Model Picker Popover** with ready-first CLI ordering and a direct **Reasoning Effort** bar inside the composer.
  - Sandboxed **HTML Live Preview**, **Deliverable Artifact Card** (Markdown / HTML / PDF export, copy, Mermaid auto-quoting), Inspector preview pane, sidebar outcome snippets, and post-turn **Next-Step Suggestions Bar**.
- **Proactive Skills, Live MCP Playground & Market Loops**:
  - Proactive built-in skills, **Always-On Capabilities Popover**, `SKILL.md` import/editing, and a live **MCP Tool Playground**.
  - Upgraded **Plugin & Agent Market** detail modals with 8 curated role packs, 1-click plugin install, localized starter prompts, and closed hire-to-chat flows.
- **In-Chat Parallel Squad & Team Escalation**:
  - In-chat 2-role parallel **Squad** collaboration with automatic synthesis, 1-click chat-to-team escalation, visual team preset builder, and explicit `/handoff` & `/team` shortcuts.
- **Companions Studio, Persistent History & Group Collaboration**:
  - Centered in-place **Companion Creation Modal** (1-sentence local AI draft with deterministic fallback, NFKC duplicate detection, ready-engine default, Markdown live preview & `.md` import) and in-place **Group Creation Modal** with quick presets.
  - Persistent companion `canonicalSessionId` auto-bind & auto-resume, dedicated **Companion History Popover** (merging main, topics, and standalone chats), live-catalog fallback model chips, installed MCP plugin binding (`allowedMcpServers`), capability folding, named delete confirmation modal, and 1-click Pin toggle on companion cards.
  - Group chat **Live Speaker Process Card** (`BotGroupLiveSpeakerCard`: pulsing avatar, 250ms ticking elapsed timer, live tool-call & reasoning status, tool count badge), mentions-only inline notice with quick `@all` button, and persisted **Stopped** (`已停止`) badges on aborted single-task and group turns.

### Changed
- **Clean Tooling & Route Naming**:
  - Renamed MCP gateway tools to **`team_*`** and **`plugin_*`**, and promoted **`/teams`** as the primary Agent Teams route (keeping `/orca` backward-compatible).
- **CLI Readiness & Low-Resolution Responsive Layouts**:
  - Unified 30-CLI readiness probing across Chat, Inbox, Scheduler, and Collab drawers; simplified CLI takeover options; localized auto-routing labels; increased companion probe timeout to `30s` with friendly error formatting.
  - Fixed low-resolution desktop layouts (`1024px–1279px` with the 256px sidebar expanded) across group chat (2-column + full-width plans at `lg`, 3-column at `xl`/`2xl`), 7 master-detail workspaces (`minmax(0,1fr)` + balanced rails), 3–4 column card grids shifted to `xl:`, and full-width `compact` `UiSegmentedControl` tabs in Inbox and Scheduler.

### Fixed
- **Companion Topic Context, Avatars & Group Scrolling**:
  - Preserved companion identity, banner, and routing on newly created empty DM sub-topics; fixed `主线` main-tab active highlight on standalone chats; added persistent companion identity pill on multi-turn chats; rendered real `CompanionAvatar` icons in the `@` mention palette; added group chat auto-scroll and crisp governance divider padding.
- **Single-Task & Group Execution Hardening**:
  - Migrated queued follow-up turns from `__new__` to the created `sessionId` on turn 1 of a brand-new task (`新建`), preserved quote-only queued entries, and restored unsent drafts on pre-session creation errors.
  - Added `AbortError` partial-output persistence (`stopped: true`) for custom API providers in single tasks and for companions in group chat; wired real Rust CLI cancellation (`cancelLocalCliTurn`) in group chat; honored `governance.projectDir` as the effective working directory; aligned 5-locale wording between the mentions-only toggle and notice.

## [0.2.0] - 2026-12-22

### Added
- **Enterprise Control Plane, Multi-Tenant RBAC & Desktop-to-Java Wiring**:
  - **Authentication & Security Gates**: Automatic `refreshToken` renewal on HTTP `401` with deduplicated in-flight refresh, `MATEONE_LOCAL_SKIP_ENABLED` server-side gate restricting `local-skip` fallback strictly to non-backend loopback mode, and Tauri origin patterns (`tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost`) in CORS defaults.
  - **Governance Console & Desktop Sync**: Added the Admin **Governance** tab (`AdminGovernanceTab`) for org-wide FinOps/DLP policy publishing, one-click sync to the local Rust bridge, and shared organization memory management; added startup & post-login desktop runtime port sync, public webhook URL resolution, and org governance auto-sync.
  - **Flyway V6 Persistence & Tenant RBAC**: Added `V6__enterprise_governance_automation_offload.sql` (5 tables: `enterprise_governance_policies`, `enterprise_shared_memories`, `enterprise_pipeline_runs`, `enterprise_approval_cards`, `enterprise_offload_jobs`) and centralized `EnterpriseTenantAccessGuard` enforcing workspace membership and permissions across Governance, Automation, Offload, Audit Log, and Executive ROI controllers (with cross-tenant update protection in `EnterpriseStateRepositoryAdapter` and `SESSION_RUN` gating on audit log writes).
  - **Flyway V7 Server-Aggregated Executive ROI Ledger**: Added `V7__enterprise_roi_telemetry.sql` (`enterprise_roi_telemetry`) and `POST /api/v1/enterprise/roi/telemetry`. `ExecutiveRoiApplicationService` aggregates spend, savings, cache hit rate, DLP hits/blocks, AI code acceptance, and per-department seats across tenant members, and builds a live model efficiency leaderboard from `DailyModelUsageRepository`.
  - **Authenticated Live SSE Event Stream**: Added `fetch`-based streaming client (`apps/web/src/lib/enterpriseEventStream.ts`) with Bearer auth, `401` refresh retry, exponential backoff, and live `enterprise.*` event topics (`enterprise.governance.updated`, `enterprise.approval.updated`, `enterprise.offload.updated`, `enterprise.roi.updated`). Added `EventBusRealtimeEventPublisher` and explicit `Cache-Control: no-cache` + `X-Accel-Buffering: no` headers on `/api/v1/events/stream`.
  - **Real IM Approval Card Dispatch**: Connected `EnterpriseAutomationApplicationService` to `ImGatewayApplicationService.dispatchNotificationForChannel` so high-risk pipeline triggers, approval cards, and approval decisions dispatch outbound notifications to enabled IM channel bindings.
  - **Real Async SSH & Cloud Sandbox Compute Offload**: Added `ComputeOffloadExecutorPort` and `RealComputeOffloadExecutor` supporting argument-array SSH execution (flag-injection validation, `0600` temp private key cleanup, 16 KB output cap, 60s timeout, force-cancel) and HTTP `POST {endpointUrl}/v1/exec` cloud sandbox execution, plus `failed` job state UI across all 5 locales.
- **Workspace Chat, Coding & Diff Review**:
  - **Split / Unified Diff Viewer & Smart Code Blocks**: Added Split and Unified diff modes with file filter and semantic light/dark diff palette tokens; auto-refreshes open Git Diff panel when a turn finishes. Added `CodeBlockCard` with line-wrap toggle, auto-collapse beyond 28 lines, and one-click shell command prefill into the terminal.
  - **Rich Rewind Preview & Prompt Navigation**: Added `RewindConfirmModal` summarizing affected turns and files before rollback, plus `PrevMessageJumpChip` and bottom jump chip with new-content pulse.
  - **Flattened Tool-Call Cards & Slim Action Bar**: Replaced nested JSON/shell wrappers with clean flat tool-call summaries (live status while running, collapsed one-line summary on success, expanded formatted command/result, full errors on failure), folded pre-tool process notes, and slimmed the per-message action bar.
  - **Context, Math & Attribution**: Rendered multiline LaTeX math reliably (`$$` / `\[` + CRLF hardening), stripped `<think>`/`<thinking>` reasoning tags from `/compact` digests and quote previews, added a real monotonic context usage ring, and showed per-message model attribution.
  - **Composer, Multimodal & Workspace Input**: Clipboard image paste and drag-and-drop upload with gallery lightbox annotation (pen, rectangle, arrow); multi-platform directory picker dialog (`ProjectFolderDialog`) and inline workspace popover for **Extra Dirs**, Git Worktrees, and multi-device targets; voice input/dictation (`VoiceInputButton`); long-paste auto-collapse cards; composer prompt history (`↑` / `↓`); clickable `path:line:col` file links; inline SVG preview lightbox; in-chat find (`⌘F` / `Ctrl+F`); pinned Plan/Todo progress bar; interactive single/multi-select clarification cards; multi-select share export (Markdown & 2× HiDPI PNG).
- **30 Local CLI Ecosystem & Unified 4-Way Multimodal Images**:
  - Expanded local CLI registry from 15 to **30** peers (`aider`, `github-copilot`, `goose`, `amp`, `droid`, `cline`, `kiro`, `auggie`, `kilo`, `crush`, `vibe`, `openhands`, `rovo-dev`, `roo-code`, `plandex`), bringing ACP warm pools to **16**.
  - Added broken cross-architecture shim filtering, TOML/JSON/YAML configured model detection, native system-instruction routing (avoiding prompt injection wrappers), scoped memory injection, honest CLI auth capability reporting, `taiyi --no-cwd`, ACP-only filter toggle, single & batch read-only quick tests, and package-manager-aware updater specs.
  - Unified 4-way cross-protocol image translation in Rust `llm-bridge` across OpenAI Chat (`image_url`), OpenAI Responses (`input_image`), Anthropic (`image` base64), and Gemini (`inlineData`), plus native CLI image delivery (`codex`, `opencode`, `aider`, ACP `promptCapabilities.image`) and Java `RustLlmBridgeAdapter` multimodal payloads.
- **8 IM Platforms with Official Brand Icons**:
  - Added official brand icon assets with consistent optical sizing and streamlined 4-column card layout for all 8 supported platforms: Feishu/Lark, DingTalk, WeCom, WeChat (iLink), Slack, Telegram, Discord, and iMessage (macOS local).
  - Pinned the IM setup wizard footer for reliable small-viewport actions.
- **Companions, Group Roundtable & Pro Arena PK**:
  - Preserved companion avatars in topic turns, added group roundtable auto-route fallback and bridge-capability enforcement (`capabilities.customBaseUrl !== false`), guarded `handleRunAllPlanSteps` failures, and introduced a spacious searchable model picker.
  - Upgraded Arena PK with quick matchup presets (`Local vs Cloud`, `Model vs CLI`, `CLI vs CLI`), `A ⇄ B` swap, full-chain Blind Mode (propagated through critiques and judge), inline Line-Diff view (`Only Differences` + expandable folds), Comparison Summary Strip, Tie recording + W-L-T Leaderboard popover, Copy/Download `.md` report, and `Alt+B` / `Alt+D` shortcuts.
- **Visual Automation & Local Cron Scheduler**:
  - Redesigned automation display with a visual schedule builder, script-mode shell command execution, preserved run history after schedule deletion, and a global execution history timeline.
- **Personalization & Local Usage Analytics**:
  - Added customizable sidebar navigation (`SidebarNavCustomizeModal`), 12-week Usage Activity Heatmap with active streak counter and 7-day cadence bars, reading appearance popover (`90%–125%` text scale, `⌘-` / `⌘+` / `⌘0`, bubble styles), and searchable keyboard shortcuts cheat sheet (`⌘/` / `Ctrl+/`).
- **Signed Desktop Auto-Updater (`tauri-plugin-updater`)**:
  - Integrated Tauri v2 signed auto-updates with Ed25519 signature verification (`pubkey` pinned in `apps/desktop/src-tauri/tauri.conf.json`), dual-source manifest resolution (GitHub Releases primary `latest.json` with Gitee mirror `docs/releases/latest-gitee.json` fallback), signed macOS `.app.tar.gz`/`.sig` and Windows NSIS `.sig` artifacts, and the **Settings → Desktop Updates** panel (`SettingsDesktopUpdateSection`) localized across all 5 languages.
  - Note: Because `v0.1.0` shipped without an embedded updater, `v0.1.0 → v0.2.0` requires a one-time direct installer install (preserving `vip.mate.mateone.desktop` and `~/.mateone/` data); starting from **`v0.2.0`**, in-app one-click upgrades are supported.
- **Curated Documentation & Release Notes**:
  - Added `docs/releases/en/0.2.0.md` and `docs/releases/zh-CN/0.2.0.md`, and refreshed the 5-language READMEs, `docs/API.md`, `docs/DEPLOYMENT.md`, `docs/USER_GUIDE.md`, and `apps/desktop/` packaging guides for `v0.2.0`.

### Changed
- **Formal `0.2.0` Release & Build Engineering**:
  - Promoted repository version across Rust, Java, Web, Desktop, FFI tests, and dev scripts from `0.2.0-SNAPSHOT` to **`0.2.0`**.
  - Unified all 5 Java Maven POMs under CI-friendly `${revision}` with `flatten-maven-plugin:1.7.0` (`.flattened-pom.xml` gitignored).
  - Added `--gitee-only` flag to `scripts/desktop-publish-github.sh` to create or update Gitee Releases independently.
  - Updated `AuditLogController.appendLog` permission requirement from `READ_ONLY` to `SESSION_RUN`.
  - Updated `ExecutiveRoiController` and `ExecutiveRoiApplicationService` to strictly scope ROI snapshots and Markdown exports by `tenantId`.

### Fixed
- Prevented offline/unauthenticated render crashes across Admin and Settings views.
- Fixed an infinite SSE refresh loop in `ExecutiveRoiTab` by passing `{ reportTelemetry: false }` when reacting to incoming `enterprise.roi.updated` events.
- Eliminated a potential duplicate SSE delivery race in standalone mode with atomic `EventBusService.publishToAllConnectedIncluding`.
- Excluded completed one-shot tasks from the scheduler Active filter and hid Pause/Resume actions for completed one-shot runs.
- Fixed `UiSelect` keyboard focus bounds when skipping disabled options and stabilized popover open transitions.
- Fixed turn-1 edited title sync, ghost Enter newline on send, diff trailing blank line calculation, lightbox wheel scrolling, CLI narration heading separation, and narrow composer fitting.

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
