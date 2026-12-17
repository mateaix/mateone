# MateOne Capability & Architecture Matrix

Overview of core subsystems across the **Rust local execution plane** (`rust/`), the **Java 21 4-layer DDD control plane** (`java/`), and the **React 19 Web & Tauri v2 Desktop workbench** (`apps/web/`, `apps/desktop/`).

| Capability | Rust Execution Plane | Java DDD Control Plane & Web Workbench | Status |
| --- | --- | --- | --- |
| Multi-platform OS & appearance abstraction | `mateone-core::{platform, theme, i18n}`, `macos`, `windows`, `linux`, `mobile`, `ffi`, `wasm` | `mateone-domain::shared`, `AppearanceController`, `I18nController`, `apps/web` (5 locales) | Ready |
| High-throughput collections & buffers | `mateone-collections` (zero-copy rings, string interning, hash maps), `mateone-agent-runtime::rope` | — | Ready |
| Auth, RBAC, scoped API keys & local mode | — | `mateone-domain::identity`, `AuthApplicationService`, `AuthController`, `AuthView` | Ready |
| Multi-protocol LLM bridge & caching | `mateone-llm-bridge::{compat, translate, cache, server}` (OpenAI Chat/Responses, Anthropic, Gemini) | `mateone-infrastructure::ai`, `ModelAccessApplicationService` | Ready |
| Provider catalog, local model discovery & routing | `mateone-llm-bridge::{catalog, discovery, pool, autopilot, router}` | `ModelAccessController`, `ModelsView`, `CostAutopilot` | Ready |
| Multi-CLI & ACP runtime orchestration | `mateone-agent-runtime::{cli_adapter, acp_client, codex_app_server, handoff, harness}` | `mateone-domain::session`, `AgentScopeHarnessAdapter`, `WorkspaceIdeView` | Ready |
| Local workspace tree, search, diff & Git worktrees | `mateone-agent-runtime::{file_browser, exec, worktree, change_set}` | `WorkspaceController`, `WorkspaceInspectorDrawer` | Ready |
| Arena PK & cross-agent consensus debate | — | `useWorkspaceArena`, `consensusDebate` | Ready |
| Companions, group chats & collaborative board | `mateone-agent-runtime::collab_hub` | `bots` bounded context, `BotGroupsPanel`, `CompanionsView` | Ready |
| Multi-agent team orchestration & gates | `mateone-agent-runtime::{orca, project_context}` | `orca` bounded context, `subagent_runs`, `OrcaTeamsView` | Ready |
| Device linking, SSH hosts & remote relay | `mateone-relay::{agent_net, ws_relay, ssh, remote_desktop, scopes}` | `devices`, `ssh`, `cloud` modules, `RemoteDevicesView` | Ready |
| PR follow-up tracker & automated review | — | `pr` bounded context, `GitHubRestClient`, `GitLabRestClient`, `PrTrackerView` | Ready |
| Cron scheduler, goals & webhooks | `mateone-core::protocol::scheduler` | `CronEvaluator`, `SchedulerApplicationService`, `GoalApplicationService`, `SchedulerView`, `GoalsView` | Ready |
| Persistent SQLite FTS5 & graph memory | `mateone-agent-runtime::memory_sqlite` | `MemoryApplicationService`, `HybridMemoryRanker`, `MemoryView` | Ready |
| Multi-platform IM bot gateway | `mateone-core::protocol::im`, `mateone-agent-runtime::im_gateway` | `im` bounded context, `ImHubView` | Ready |
| MCP gateway, sandboxed apps & Ghost tools | `mateone-mcp-gateway::{host, mcp_apps, ghost_tools, browser, voice}` | `plugins` bounded context, `SkillHubView` | Ready |
| Visual DAG workflow engine | — | `workflow` bounded context, `WorkflowDagView` | Ready |
| Security guardrails, CSP & audit hash chain | `mateone-core::http_security`, `mateone-agent-runtime::{policy, permission_gate, audit_trace}` | `SecurityConfigurationValidator`, `RateLimitFilter`, `AuditController` | Ready |
| Unified CLI daemon, Docker & CI verification | `mateone-cli` (`probe`, `daemon`, `headless`) | `docker-compose*.yml`, `.harness/verify.py`, `scripts/e2e_verify.py` | Ready |
