# Cindy → MateOne Feature Parity Matrix

| Cindy Subsystem / Package | MateOne Rust Crate | MateOne Java DDD / React 19 Module | Target Round | Status |
| --- | --- | --- | --- | --- |
| Multi-platform OS/Mobile abstraction (`agent-desktop` style) | `mateone-core::platform`, `macos`, `windows`, `linux`, `mobile`, `ffi`, `wasm` | `apps/web` (React 19) | R1 | [x] |
| High-performance collections (`zed` style) | `mateone-collections` (`FxHash`, `RingBuf`, `StringInterner`, `Bytes`) | — | R1 | [x] |
| `design-tokens` / `appearance` / Dark Mode + `en`-primary i18n | `mateone-core::theme`, `mateone-core::i18n`, `ffi`, `wasm` | `mateone-domain::shared`, `AppearanceController`, `I18nController`, `apps/web` | R1 | [x] |
| `device-link-protocol` & `agent-net-protocol` | `mateone-core::protocol::{device_link, agent_net}` | `V1__init_cindy_parity_schema.sql` (`devices`) | R1 | [x] |
| `maker-shared/liveTaskPriority` | `mateone-core::protocol::inbox` | `mateone-domain::session::LiveTaskPriority` | R1 | [x] |
| `maker-scheduler` types | `mateone-core::protocol::scheduler` | `mateone-domain` + `schedules` | R1 | [x] |
| `plugin-protocol` Ghost v3 manifest | `mateone-core::protocol::plugin` | `plugins`, `ghost_cards` | R1 | [x] |
| `slack-hook-protocol` / `lizi-im` types | `mateone-core::protocol::im` | `mateone-domain::shared::ImChannelType` | R1 | [x] |
| `localDb/schema.ts` | — | `mateone-infrastructure` Flyway V1 + MyBatis-Plus 4 | R1 | [x] |
| `auth-client` & local skip-login | — | `mateone-domain::identity`, `AuthApplicationService`, `AuthController`, `apps/web::AuthView` | R1 | [x] |
| `anthropic-compat-proxy` | `mateone-llm-bridge::compat` | `mateone-infrastructure::ai` | R2 | [x] |
| `anthropic-responses-bridge` & `responses-anthropic-bridge` | `mateone-llm-bridge::translate` | `mateone-infrastructure::ai` (Spring AI 2.1 + Rust Bridge) | R2 | [x] |
| `responses-chat-bridge` | `mateone-llm-bridge::translate` | `mateone-infrastructure::ai` | R2 | [x] |
| `model-providers` / `model-compat` / `embedding-client` | `mateone-llm-bridge::catalog` | `ModelAccessApplicationService`, `ModelAccessController`, `apps/web::ModelsView` | R2 | [x] |
| Subscription pool & Daily usage / billing + AgentScope Harness | `mateone-llm-bridge::pool` | `SubscriptionPoolSelector`, `AgentScopeHarnessAdapter`, `apps/web::ModelsView` | R2 | [x] |
| `maker-core` / `maker-cc-manager` / `maker-pi-manager` | `mateone-agent-runtime` | `mateone-domain::session` + `AgentScope` harness + `apps/web` | R3-R9 | [x] |
| `file-browser-core` / `remote-file-service` / `worktree` | `mateone-agent-runtime` | `workspace` + `apps/web` | R5-R6 | [x] |
| Bot profiles, Bot groups, Session shares | — | `bots` bounded context + `apps/web` | R10-R11 | [x] |
| `device-link` / `device-link-relay` / `agent-net*` | `mateone-relay` | `devices` bounded context + `apps/web` | R16-R30 | [x] |
| `maker-remote-ssh` / `remote-daemon` / `heartbeat-client` | `mateone-relay` | `ssh` + `cloud` + `apps/web` | R20-R25 | [x] |
| `orca-workflow` (parallel teams, attention, presets, `project-context`, `turn-change-set`) | `mateone-agent-runtime::{orca, project_context, change_set}` | `orca` bounded context + `subagent_runs` + `apps/web::OrcaTeamsView` | R31-R35, R41-R43 | [x] |
| `github-client` / `gitlab-client` PR follow-up & Auto-Review | — | `GitHubRestClient`, `GitLabRestClient`, `pr` bounded context, `PrActionEvaluator`, `apps/web::PrTrackerView` | R36-R40, R44-R45 | [x] |
| `maker-scheduler` engine & Webhooks | — | `CronEvaluator`, `SchedulerApplicationService`, `WebhookController`, `RoutineEventAdmission`, `SchedulerView` | R46-R49, R55-R56 | [x] |
| `sessionGoals` & `makerMemory` | — | `GoalApplicationService`, `GoalSchedulerWorker`, `MemoryApplicationService`, `HybridMemoryRanker`, `GoalsView`, `MemoryView` | R50-R54, R57-R60 | [x] |
| `lizi-im` & `wechat-ilink` (7 IM platforms) | — | `im` gateway + `apps/web` | R6 | [x] |
| `lizi-mcps` / `cindy-tools` / `browser-control-runtime` / `voice-input-core` | `mateone-mcp-gateway` | `plugins` + `apps/web` | R6 | [x] |
| `cindy-headless` / CLI daemon | `mateone-cli` | — | R6 | [x] |
| Smart LLM Router, Sandbox Policy, RBAC/Audit, SSE Bus | `mateone-llm-bridge`, `mateone-agent-runtime` | `mateone-control-plane` + `apps/web` | R7 | [ ] |
| Visual Workflow DAG, Graph+Vector Memory, E2E & Docker | Full workspace | Full DDD modules + `apps/web` | R8 | [ ] |
