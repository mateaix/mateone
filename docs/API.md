# MateOne API & CLI Reference / MateOne 接口与命令行参考

English is the primary documentation language; concise Chinese (`zh-CN`) summaries follow where helpful.

## 1. Unified Rust CLI & Daemon (`mateone`)

Binary crate: `rust/crates/cli` (`mateone-cli`)

| Command | Default Port(s) | Purpose |
| --- | --- | --- |
| `mateone probe` | — | Print host OS `PlatformAdapter` capabilities, paths, appearance, and default ports as JSON |
| `mateone headless "<prompt>"` | — | Execute a single non-interactive agent turn via `SessionRegistry` |
| `mateone bridge [--port 8081]` | `8081` | Start `mateone-llm-bridge` (4-way multimodal translation across OpenAI Chat / Responses / Anthropic / Gemini, smart router, semantic cache, `/metrics`) |
| `mateone runtime [--port 8082]` | `8082` | Start `mateone-agent-runtime` (Harnesses, Rope diff, File browser, Worktree, Agent Teams, local Cron scheduler, Sandbox Policy, Audit trace) |
| `mateone relay [--port 8083]` | `8083` | Start `mateone-relay` (Device Link WebSocket/HTTP, AgentNet tunnels, SSH relay, remote desktop gate) |
| `mateone mcp [--port 8084]` | `8084` | Start `mateone-mcp-gateway` (JSON-RPC 2.0 `/mcp`, 73 built-in tools: `ssh_*`, `browser_*`, `computer_*`, `android_*`, `team_*`, `plugin_*`, `memory_*`, `project_*`, CSP validator, Voice pricing, `/metrics`) |
| `mateone daemon` | `8081-8084` | Run all four Rust services concurrently in one supervisor process |
| `mateone start [--web-port 5173]` | `8081-8084`, `5173` | Run the 4-in-1 Rust daemon plus static SPA Web UI (`/__mateone_ports.json`, HTML port injection) for Zero-Java personal mode |

Local-only Rust scheduler endpoints on `:8082`: `/v1/local-store/schedules`, `/v1/local-store/schedules/{id}`, `/v1/local-store/schedules/{id}/status`, `/v1/local-store/schedules/{id}/trigger`, `/v1/local-store/schedules/{id}/runs`, `/v1/local-store/schedules/{id}/validate-capabilities`.

## 2. Java 21 4-Layer DDD Control Plane (`:8080`)

All authenticated APIs require `Authorization: Bearer <jwt>` (or `/api/v1/auth/local-skip` in local desktop mode). Response envelope: `{ "code": "OK", "message": "...", "data": ..., "timestamp": ... }`. Responses propagate W3C `traceparent` headers (`TraceContextFilter`) and `X-RateLimit-Remaining` (`RateLimitFilter`).

### Core & Identity (`/api/v1/auth`, `/api/v1/i18n`, `/api/v1/appearance`, `/api/v1/preferences`)
- `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/local-skip`, `GET /api/v1/auth/me`
- `GET /api/v1/i18n/messages?locale=en|zh-CN|ja|es|ko`
- `GET /api/v1/appearance/themes`, `PUT /api/v1/preferences`

### Models, Sessions, Orca, PR Follow-up
- `/api/v1/models/**`: custom providers (`AES-256-GCM` secret vault), subscription pools, quota tracking, local Ollama/LM Studio discovery
- `/v1/models`, `/v1/chat/completions`, `/v1/responses`, `/v1/messages`: OpenAI/Anthropic-compatible cloud LLM gateway (JWT Bearer or `mo_live_*` key) preserving `tools`, `tool_calls`, reasoning, and multimodal payloads with billing, DLP, and channel fallback
- `/api/v1/sessions/**`: inbox sections (`inbox`/`working`/`snoozed`/`archived`), priority ranking, cross-harness handoff, tags, public shares, subagent transcripts
- `/api/v1/bots/**` & `/api/v1/bot-groups/**`: AI Companions studio profiles (with `canonicalSessionId` auto-resume, fallback chains, MCP plugin bindings), group chats, threads, plans, and governance policies
- `/api/v1/orca/**`: Agent Teams collaboration (primary UI route `/teams`, `/orca` kept compatible), saved topology presets, attention reports
- `/api/v1/prs/**`: GitHub/GitLab PR tracking, action evaluator, auto-review orchestration

### Scheduler, Goals, Graph Memory, IM & Marketplace
- `/api/v1/schedules/**`, `POST /api/v1/webhooks/{token}` (public webhook receiver)
- `/api/v1/goals/**`: long-horizon session goals & due evaluation
- `/api/v1/memory/**`: CRUD, `/search` (64-dim vector + FTS), `/import`, `/export`, `/consolidate`, `/learn`, `/edges`, `/graph`, `/graph-search` (temporal decay), `/distill`
- `/api/v1/im/**`: 8-platform IM hub (`feishu`, `dingtalk`, `wecom`, `wechat`, `slack`, `telegram`, `discord`, `imessage`) with official brand icons and outbound approval notification dispatch (`dispatchNotificationForChannel`)
- `/api/v1/skills/**`, `/api/v1/plugins/**`, `/api/v1/mcp/servers/**`, `/api/v1/ghost-cards/**`, `/api/v1/mcp/view-states`, `/api/v1/media/**`, `/api/v1/voice/**`

### Enterprise Control Plane & Live Sync (`v0.2.0+`, Flyway V1–V7)
All enterprise endpoints enforce workspace membership and RBAC via `EnterpriseTenantAccessGuard` using `X-Tenant-Id` header or `tenantId` query parameter (falling back cleanly to `org-default` for standalone dev). Auth refresh uses `POST /api/v1/auth/refresh`; server-side `local-skip` login is gated by `MATEONE_LOCAL_SKIP_ENABLED`.

- **Governance & Shared Org Brain**: `GET/PUT /api/v1/enterprise/governance-policy`, `GET/POST /api/v1/enterprise/shared-memories`, `DELETE /api/v1/enterprise/shared-memories/{id}` (persisted in Flyway V6; broadcasts `enterprise.governance.updated`)
- **Headless Pipelines & IM Approval Cards**: `GET /api/v1/enterprise/pipelines`, `POST /api/v1/enterprise/pipelines/{pipelineId}/trigger`, `GET /api/v1/enterprise/pipelines/runs`, `GET/POST /api/v1/enterprise/approvals`, `POST /api/v1/enterprise/approvals/{approvalId}/decide`, `POST /api/v1/enterprise/pipelines/reset-history` (dispatches IM notifications via enabled bindings; broadcasts `enterprise.approval.updated`)
- **Real SSH & Cloud Sandbox Compute Offload**: `GET/POST /api/v1/enterprise/offload/jobs`, `POST /api/v1/enterprise/offload/jobs/{id}/complete`, `POST /api/v1/enterprise/offload/jobs/{id}/cancel`, `POST /api/v1/enterprise/offload/jobs/reset` (async execution via `RealComputeOffloadExecutor` for registered SSH hosts and HTTP `/v1/exec` cloud sandboxes; broadcasts `enterprise.offload.updated`)
- **Server-Aggregated Executive ROI Ledger**: `GET /api/v1/enterprise/roi/summary`, `GET /api/v1/enterprise/roi/report`, `POST /api/v1/enterprise/roi/telemetry` (persisted per tenant/month/seat in Flyway V7 `enterprise_roi_telemetry`; combines live spend/savings/DLP/acceptance rollups with `DailyModelUsageRepository`; broadcasts `enterprise.roi.updated`)
- **Tenants, Audit & Workflows**:
  - `/api/v1/tenants/**`: multi-tenant workspaces, member roles (`OWNER`/`ADMIN`/`MEMBER`/`VIEWER`/`BOT`), scoped API keys (`mo_live_*`), `/rbac/check`
  - `/api/v1/audit/logs` (`GET` requires `AUDIT_READ`, `POST` requires `SESSION_RUN`), `/api/v1/audit/verify`: immutable SHA-256 hash-chained security audit trail
  - `/api/v1/events/stream` (`Cache-Control: no-cache`, `X-Accel-Buffering: no`), `/api/v1/events/publish`, `/api/v1/events/recent`: authenticated SSE hub consumed via streaming `fetch`
  - `/api/v1/workflows/**`: Workflow DAG creation (Kahn cycle rejection), parallel wave execution, `APPROVAL` checkpoint pause/resume
- `/actuator/health`, `/actuator/info`, `/actuator/metrics`: Spring Boot Actuator health & Micrometer metrics

## 3. Rust Agent Runtime Engineering Endpoints (`--runtime-port`, daemon default `:8082`)

- **Interactive Permission Gate**
  - `GET /v1/cli/permissions/pending?session_id=<id>`: List pending tool/command authorization requests awaiting user approval.
  - `POST /v1/cli/permissions/{request_id}/resolve`: Resolve a gate with `{ "decision": "allow_once" | "allow_always" | "deny", "option_id": ... }`.
- **Per-Turn Git ChangeSet & Rollback**
  - `GET /v1/sessions/{session_id}/change-sets/summary`: Retrieve tracked turn-by-turn file ChangeSets (`files`, `insertions`, `deletions`, `reverted`).
  - `POST /v1/sessions/{session_id}/change-sets/{turn_id}/revert`: Safely revert edits introduced in `turn_id` back to their pre-turn Git snapshot (path-traversal guarded).
- **Isolated Session Worktrees**
  - `POST /v1/git/worktrees/isolate`: Provision or reuse an isolated Git worktree branch for a session under `.mateone-worktrees/`.
- **30 Local CLI Discovery, Streaming & Updates**
  - `GET /v1/harnesses/local-cli`: Probe all 30 CLI peers (version, resolved path, install source, writability, login status, configured model, broken-shim filtering).
  - `POST /v1/cli/turns/stream` & `POST /v1/cli/turns/{turn_id}/cancel`: Stream SSE turns via ACP warm pools, Codex App Server, or headless CLIs with structured `images[]`, permission mode, and credential routing (`native` / `bridge` / `custom`).
  - `GET /v1/cli-updates/check` & `POST /v1/cli-updates/run`: Check and run package-manager-aware updates (`npm` / `homebrew`).
- **Zero-Java Local Workspace Store**
  - `/v1/local-store/sessions/**`, `/v1/local-store/bots/**`, `/v1/local-store/providers/**`, `/v1/local-store/schedules/**`: Local SQLite persistence with FTS5 full-text search for Zero-Java personal mode.
- **Managed Project App Runner**
  - `POST /v1/projects/runtime/detect` & `POST /v1/projects/runtime/status`: Auto-detect project launch profile (Node.js, Python, static HTML, native `.blend`) and query live process status/logs.
  - `POST /v1/projects/runtime/start` & `POST /v1/projects/runtime/stop`: Start a managed project process or gracefully terminate it (`SIGTERM`, 2s fallback to `SIGKILL`) so lock files are cleaned up.
  - `GET /v1/projects/runtime/list`: List all managed project processes currently tracked by the runtime.
- **Built-in Runtime Toolchains**
  - `GET /v1/toolchains/status`: Inspect availability, resolved path, source (`system` / `managed`), and version for `node`, `python3`, `uv`, `git`, and `blender`.
  - `POST /v1/toolchains/install`: Install an allowlisted runtime (`node`, `python3`, `uv`, `git`, `blender`) via `brew` (macOS) or `winget` (Windows). Rejects unknown IDs with HTTP `400`.
- **Local Media & Native Open**
  - `GET /v1/files/raw`: Stream local images, Office/PPTX/binary deliverables, and `.glb`/`.gltf`/`.obj` 3D assets directly with strict path-traversal protection (`403` on escape), expanded MIME types, and `download=true` (Axum boolean query) returning RFC 5987 UTF-8 `Content-Disposition: attachment`.
  - `POST /v1/files/open-native`: Open a project file (such as `.blend`) in the OS default application or reveal it in Finder/Explorer.
- **SSH & Automated Ops Workbench**
  - `/v1/ssh/profile`, `/v1/ssh/tools`, `/v1/ssh/events`: Runtime capability profile, tool descriptors, and SSE event stream.
  - `/v1/ssh/hosts`, `/v1/ssh/hosts/import`, `/v1/ssh/hosts/sync-local`, `/v1/ssh/hosts/{id}/connect`, `/v1/ssh/hosts/{id}/disconnect`, `/v1/ssh/keys`, `/v1/ssh/host-keys`: Host vault CRUD, `~/.ssh/config` sync, key manager, and host key trust reset.
  - `/v1/ssh/pty/open`, `/v1/ssh/pty/{session_id}/ws`, `/v1/ssh/pty/{session_id}/close`: Multi-tab PTY sessions (`8–16ms` micro-batched streaming; desktop Tauri v2 also mirrors high-frequency streams over `Channel`).
  - `/v1/ssh/sftp/{list,read,write,mkdir,remove,rename,upload,download}` & `/v1/ssh/scripts/exec`: Remote file management, drag upload, LF/CRLF conversion, and script dispatch.
  - `/v1/ssh/ops/{metrics,logs,service,containers,batch}`, `/v1/ssh/reviews`, `/v1/ssh/reviews/{id}/decide`, `/v1/ssh/audit`, `/v1/ssh/recordings`: Standardized ops probes, batch execution, Adversarial Review TOCTOU approval gate, SQLite audit ledger, and NDJSON/asciicast replay.
- **Remote Connection & Home Gateway**
  - `/v1/remote/overview`, `/v1/remote/config`, `/v1/remote/gateway/{start,stop}`, `/v1/remote/pair-code`, `/v1/remote/token/rotate`, `/v1/remote/peers/{peer_id}/revoke`, `/v1/remote/disconnect-all`, `/v1/remote/unattended`, `/v1/remote/tunnel/{start,stop}`: Home remote gateway lifecycle, pairing unlock, peer revocation, and daemon autostart.
  - `/v1/remote/traffic`, `/v1/remote/desktop/snapshot`, `/v1/remote/terminal/ws`, `/v1/remote/power/{challenge,execute}`, `/v1/remote/wol`, `/v1/remote/ssh/authorize-key`: Traffic telemetry, remote terminal WS, power actions, Wake-on-LAN, and peer SSH key distribution.
- **Browser Use (MV3 Extension + Isolated Chrome CDP)**
  - `/api/local/browser-ext/status`, `/api/local/browser-ext/config`, `/api/local/browser-ext/pair-code`, `/api/local/browser-ext/pair`, `/api/local/browser-ext/clients/{client_id}`, `/api/local/browser-ext/ws`, `/api/local/browser-ext/actions`: 3-target router (`my_browser` / `isolated` / `sidebar`), 6-digit pairing, first-frame WS auth, policy guards, and automatic bare-URL normalization.
  - `/api/local/browser-ext/isolated/{status,start,stop}`, `/api/local/browser-ext/clip`, `/api/local/browser-ext/clips`, `/api/local/browser-ext/open-dir`, `/api/local/browser-ext/download.zip`: Isolated Chrome CDP lifecycle, webpage quick-clips, and bundled extension package access.
- **Computer Use & Android ADB Automation**
  - `/api/local/computer-use/{status,config,actions}`: Cross-platform desktop automation (macOS / Windows / Linux 13-fn parity) with localized app launch aliases, host-window refusal, hotkey blocking, password-field refusal, and stale snapshot checks.
  - `/api/local/android-use/{status,config,actions}`: Android ADB device enumeration, UI tree summaries, tap/swipe/keyevent/ASCII text actions with strict input guards.
- **Runtime Process & Resource Monitor**
  - `GET /v1/runtime/resources`: Report host CPU/memory telemetry, active CLI turns, and warm daemon process pools.
  - `POST /v1/runtime/pools/evict`: Evict idle runtime/CLI worker pools to reclaim host memory.
- **Pure-Rust Code & Git Studio (`mateone-git-studio`, `/v1/git-studio/**`)**
  - `GET /v1/git-studio/status`, `GET /v1/git-studio/branches` (`localOnly`, `limit`): Cached status & bounded branch/tag listings (`Arc` zero-copy status cache; immediately invalidated on mutations).
  - `POST /v1/git-studio/log`, `GET /v1/git-studio/commit-detail`, `POST /v1/git-studio/diff`: Commit topology graph, commit detail, and Side-by-Side/Unified/untracked diff (`File::take` bounded reads in `spawn_blocking`).
  - `POST /v1/git-studio/{stage,unstage,hunk,discard,commit,push,pull,fetch,checkout,cherry-pick,revert}`: Stage/unstage/hunk ops, discard/delete confined to repo root, commit, sync, branch switching, cherry-pick, and revert.
  - `GET /v1/git-studio/stashes`, `POST /v1/git-studio/stash/{push,apply,drop}`: Stash management.
  - `GET /v1/git-studio/{tree,dir,files-index,file,blame,search}`, `POST /v1/git-studio/file/save`: Lazy directory tree, server-filtered file index, bounded code file reads, on-demand Blame, full-text search (Git grep + `spawn_blocking` fallback), and atomic save.
  - `GET /v1/git-studio/pr/{context,list,detail,resolve-url}`, `POST /v1/git-studio/pr/{create,merge,comment,checkout}`: Unified GitHub/GitLab/Gitee PR workbench with bounded TTL/LRU caches (`64` max).
- **Artifacts Studio & Sandboxed Runtime (`mateone-artifact-engine`)**
  - `GET/POST /v1/artifacts`, `GET /v1/artifacts/templates`, `GET /v1/artifacts/events` (SSE), `POST /v1/artifacts/{from-template,import}`: Artifact CRUD, templates, live event stream, and import.
  - `GET /v1/artifacts/blender/status`, `POST /v1/artifacts/blender/compile`: Blender 3D compilation pipeline.
  - `POST /v1/artifacts/{id}/{duplicate,rollback,audit,clear,db}`, `GET /v1/artifacts/{id}/{diff,source,files/*,export/html,export/zip}`: Versioning, diff/rollback, audit, export, and per-artifact database admin.
  - `GET /a/{ref}`, `GET /a/{ref}/`, `GET /a/{ref}/{*path}`, `POST /a/{ref}/_api/db`: Sandboxed live artifact serving (paired with 11 `artifact_*` MCP tools on `:8084/mcp`).
- **Permission Modes & Tauri v2 Desktop Commands**
  - `POST /v1/cli/turns/stream` supports `permissionMode`: `default` | `auto` | `bypassPermissions` | `plan` (auto mode delegates to the Rust `auto_reviewer` classifier using the loopback-guarded `:8081` bridge). Also emits `status` (`spawning`, `warm_hit`, `resuming_thread`, `starting_thread`, `starting_turn`, `waiting_model`, `mcp_starting`, `compacting`, `rerouted`, `auth_recovery`, `planning`, `retrying`, `fallback_exec`) and `tool_output_delta` streaming events.
  - `POST /v1/cli/codex/prewarm`: Background prewarm endpoint for the Codex `app-server` warm pool (`600s` TTL), returning `{ "status": "warming" | "already_warm" }`.
  - Desktop Tauri commands (`apps/desktop/src-tauri`): `desktop_print_webview` (requires `core:webview:allow-print`) for native macOS/Windows/Linux PDF printing, `open_external_url` for safe `http(s)://` opening, and `subscribe_open_code_files` (`Channel` + `~/.mateone/desktop-open.lock` single-instance forwarder) for OS right-click **Open With** file associations.
- **Pure-Rust Multi-Database Connector & Security Audit (`/v1/db/**`)**
  - Zero-OpenSSL drivers for PostgreSQL, MySQL, SQLite, ClickHouse, Redis, MSSQL, and MongoDB with Singleflight pooling and payload budget protection.
  - Connection management, auto-discovery (`.env` / `docker-compose` / URL / JDBC), schema inspection, read-only & guarded execution, `EXPLAIN`, health inspection (3 workflows), 3-layer anti-bypass masking, TOCTOU approval tokens, SQLite path guard, and SHA-256 hash-chained audit ledger.
  - Exposes **7 `db_*` MCP tools** on `:8084/mcp`: `db_connections_list`, `db_discover`, `db_schema_inspect`, `db_query_readonly`, `db_execute_guarded`, `db_explain`, `db_health_inspect`.
- **Developer Workbench Backend (`server_workbench.rs`, `/v1/workbench/**`)**
  - API Runner: HTTP execution with `{{var}}` interpolation, 2 MiB response cap, 4 assertion types (`status_equals`, `max_latency_ms`, `body_contains`, `json_path_equals`), sensitive header redaction, `0600` persistence, and multiline cURL parser.
  - Docker & Kubernetes read-only overview/safe actions (strict regex validation on ID/Namespace/Pod, zero `sh -c`, graceful degradation when unavailable).
  - Unified Logs Center: Docker, K8s, database security audit ledger, and safe local `.log`/`.jsonl` files (blocks sensitive paths; level/keyword/TraceID filtering & JSON parsing).
  - Local listening port scan and guarded two-step release (protects PID ≤ 1, self, and core MateOne ports).
- **Knowledge Vault & Memory APIs (`v0.3.3`, `/v1/memory/**`)**
  - `POST /v1/memory/vault/sync`: Bidirectionally syncs `~/.mateone/vault/` Markdown notes, YAML Frontmatter, SSH/DB entity archives, and `[[wikilink]]` graph edges with pre-write DLP scrubbing.
  - `GET /v1/memory/vault/graph?seed=<entity>`: Returns the local knowledge graph nodes and edges (`ssh_host`, `database`, `repo_module`, `runbook`, `incident`) for `MemoryGraphCanvas`.
  - Hybrid retrieval combines **BM25 + Semantic + PPR + ACT-R decay + MMR** returning tiered L0/L1 context; low-risk fields auto-evolve in place while high-risk contradictions queue in `inbox/`.
  - Exposes **3 new MCP tools** on `:8084/mcp` (alongside existing `memory_search` & `memory_save`): `memory_evolve`, `memory_feedback`, `memory_vault_sync`.
- **Native macOS Computer Use CG/AX FFI & Structured MCP Summaries (`v0.3.3`)**
  - macOS `computer_platform_macos.rs` uses native CoreGraphics and ApplicationServices FFI instead of `osascript` subprocesses (`computer_list_windows`: `20,000 ms` → `21.3 ms` / `4.6 ms` filtered; `computer_get_window_state`: `1,686 ms` → `15.5 ms`; `computer_status`: `119.7 ms` → `4.9 ms`).
  - All **43** automation MCP tools (`computer_*` 18, `browser_*` 18, `android_*` 7) return structured JSON summaries via `McpToolCallResult::with_json_summary`.
- **Non-Blocking Git Endpoints (`v0.3.3`)**
  - `/v1/git/context`, `/v1/git/diff`, `/v1/git/snapshot`, `/v1/git/worktrees`, `/v1/git/worktrees/create`, and `/v1/git/worktrees/remove` execute inside `tokio::task::spawn_blocking` with adaptive polling (`1ms`/`4ms`/`15ms`).
  - `inspect_git_context` uses 2 spawns (`rev-parse --show-toplevel` + `status --porcelain=v2 --branch`) instead of 4 serial spawns; `git_diff_text` caps total output at `512 KiB`.
- **MCP Gateway Tool Count (`:8084/mcp`)**
  - Total built-in MCP tools in `v0.3.3`: **`89`** (expanded from `86` in `v0.3.2`; includes `browser_*`, `computer_*`, `android_*`, `ssh_*`, `artifact_*`, `db_*`, `memory_*`, `project_*`, `doc_*`, `team_*`, and `plugin_*`).
