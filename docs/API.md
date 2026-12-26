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
| `mateone mcp [--port 8084]` | `8084` | Start `mateone-mcp-gateway` (JSON-RPC 2.0 `/mcp`, `team_*` & `plugin_*` tools, Browser/Docs runtime, CSP validator, Voice pricing, `/metrics`) |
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
  - `GET /v1/files/raw`: Stream local images and `.glb`/`.gltf`/`.obj` 3D assets directly with strict path-traversal protection (`403` on escape).
  - `POST /v1/files/open-native`: Open a project file (such as `.blend`) in the OS default application or reveal it in Finder/Explorer.
- **Runtime Process & Resource Monitor**
  - `GET /v1/runtime/resources`: Report host CPU/memory telemetry, active CLI turns, and warm daemon process pools.
  - `POST /v1/runtime/pools/evict`: Evict idle runtime/CLI worker pools to reclaim host memory.
