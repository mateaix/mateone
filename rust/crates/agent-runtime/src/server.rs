use std::path::PathBuf;
use std::sync::Arc;

use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderValue, StatusCode},
    response::{
        sse::{KeepAlive, Sse},
        IntoResponse,
    },
    routing::{get, patch, post, put},
    Json, Router,
};
use serde::{Deserialize, Serialize};

use crate::audit_trace::AuditTraceStore;
use crate::change_set::ChangeSetTracker;
use crate::cli_adapter::{
    inspect_local_cli_harnesses_with_refresh, normalize_harness_kind, spawn_cli_turn_stream,
    warm_local_cli_harness_cache, ActiveCliTurns, CliTurnStreamRequest,
};
use crate::exec::{run_workspace_command, ShellExecRequest, ShellExecResult};
use crate::file_browser::{
    fuzzy_find_files, list_directory_browser, list_workspace_tree, read_workspace_file,
    save_image_attachment, search_workspace_content, FileBrowserError,
};
use crate::harness::{HarnessKind, TurnRequest};
use crate::im_gateway::{
    chunk_im_message, deliver_im_outbound, max_chars_for_platform, supported_im_platforms,
    test_im_connection,
};
use crate::local_store::{
    AppendLocalMessageReq, CreateLocalImBindingReq, CreateLocalSessionReq, HandoffLocalSessionReq,
    LocalWorkspaceStore, PatchLocalGoalReq, PatchLocalImBindingReq, PatchLocalSessionReq,
    SnoozeLocalSessionReq, ToggleLocalFavoriteReq, UpdateLocalAppearanceReq,
    UpdateLocalImDefaultsReq, UpsertLocalBotReq, UpsertLocalGoalReq, UpsertLocalProviderReq,
};
use crate::policy::{SandboxPolicyEngine, ToolPolicyRule};
use crate::project_context::ProjectContextStore;
use crate::registry::SessionRegistry;
use crate::rope::{compute_diff_hunks, RopeBuffer};
use crate::turn_queue::QueuedTurnItem;
use crate::worktree::{
    capture_snapshot, create_worktree, git_diff_text, inspect_git_context, list_worktrees,
    remove_worktree, GitError,
};

#[derive(Clone)]
pub struct RuntimeAppState {
    pub registry: Arc<SessionRegistry>,
    pub project_context: Arc<ProjectContextStore>,
    pub change_sets: Arc<ChangeSetTracker>,
    pub policy: Arc<mateone_collections::RwLock<SandboxPolicyEngine>>,
    pub audit_traces: Arc<AuditTraceStore>,
    pub active_cli_turns: Arc<ActiveCliTurns>,
    pub local_store: Arc<LocalWorkspaceStore>,
    pub memory_store: Arc<crate::memory_sqlite::SqliteMemoryStore>,
    pub collab_hub: Arc<crate::collab_hub::CollabHubStore>,
    pub scheduler: Arc<crate::local_scheduler::LocalSchedulerStore>,
    pub workflows: Arc<crate::workflow_engine::WorkflowEngineStore>,
    pub apps_store: Arc<crate::apps_store::AppsStateStore>,
    pub artifacts: Arc<crate::server_artifacts::ArtifactsRuntime>,
    pub project_runtime: Arc<crate::project_runtime::ProjectRuntimeManager>,
    pub ssh_ops: Arc<crate::server_ssh::SshOpsRuntime>,
    pub db_ops: Arc<crate::server_db::DbOpsRuntime>,
    pub workbench: Arc<crate::server_workbench::WorkbenchRuntime>,
    pub remote_access: Arc<crate::server_remote::RemoteAccessRuntime>,
    pub browser_ext: Arc<crate::browser_ext::BrowserExtManager>,
    pub browser_isolated: Arc<crate::browser_isolated::IsolatedBrowserManager>,
    pub computer_use: Arc<crate::computer_use::ComputerUseManager>,
    pub android_use: Arc<crate::android_use::AndroidUseManager>,
    pub harness_capabilities: Arc<crate::harness_sync::HarnessCapabilityStore>,
    pub http: reqwest::Client,
}

impl RuntimeAppState {
    pub fn new() -> Self {
        Self::with_local_store(Arc::new(LocalWorkspaceStore::open_default()))
    }

    pub fn with_local_store(local_store: Arc<LocalWorkspaceStore>) -> Self {
        let mem_db_path = local_store.db_path().with_file_name("memory.db");
        let collab_path = local_store.db_path().with_file_name("collab-hub.json");
        let schedules_path = local_store.db_path().with_file_name("schedules.json");
        let workflows_path = local_store.db_path().with_file_name("workflows.json");
        let apps_path = local_store.db_path().with_file_name("apps-state.json");
        let artifacts = Arc::new(crate::server_artifacts::ArtifactsRuntime::open_beside(
            local_store.db_path(),
        ));
        let ssh_ops = Arc::new(crate::server_ssh::SshOpsRuntime::open_beside(local_store.db_path()));
        let db_ops = Arc::new(crate::server_db::DbOpsRuntime::open_beside(
            local_store.db_path(),
            Arc::clone(&ssh_ops.pool),
        ));
        let workbench = Arc::new(crate::server_workbench::WorkbenchRuntime::open_beside(
            local_store.db_path(),
        ));
        let remote_access = Arc::new(crate::server_remote::RemoteAccessRuntime::open_beside(local_store.db_path()));
        let browser_ext = Arc::new(crate::browser_ext::BrowserExtManager::open_beside(local_store.db_path()));
        let browser_isolated = Arc::new(crate::browser_isolated::IsolatedBrowserManager::open_beside(local_store.db_path()));
        let computer_use = Arc::new(crate::computer_use::ComputerUseManager::open_beside(local_store.db_path()));
        let android_use = Arc::new(crate::android_use::AndroidUseManager::open_beside(local_store.db_path()));
        let (harness_capabilities, initial_policy) =
            crate::harness_sync::init_store_and_policy(local_store.db_path());
        let memory_store = crate::memory_sqlite::SqliteMemoryStore::open_at(&mem_db_path)
            .expect("open sqlite memory store");
        let _ = memory_store.migrate_legacy_memories(&local_store.list_memories());
        let http = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(12))
            .build()
            .unwrap_or_default();
        Self {
            registry: Arc::new(SessionRegistry::new()),
            project_context: Arc::new(ProjectContextStore::new()),
            change_sets: Arc::new(ChangeSetTracker::new()),
            policy: Arc::new(mateone_collections::RwLock::new(initial_policy)),
            audit_traces: Arc::new(AuditTraceStore::new()),
            active_cli_turns: Arc::new(ActiveCliTurns::new()),
            local_store,
            memory_store: Arc::new(memory_store),
            collab_hub: Arc::new(crate::collab_hub::CollabHubStore::open_at(collab_path)),
            scheduler: Arc::new(crate::local_scheduler::LocalSchedulerStore::open_at(schedules_path)),
            workflows: Arc::new(crate::workflow_engine::WorkflowEngineStore::open_at(workflows_path)),
            apps_store: Arc::new(crate::apps_store::AppsStateStore::open_at(apps_path)),
            artifacts,
            project_runtime: Arc::new(crate::project_runtime::ProjectRuntimeManager::new()),
            ssh_ops,
            db_ops,
            workbench,
            remote_access,
            browser_ext,
            browser_isolated,
            computer_use,
            android_use,
            harness_capabilities,
            http,
        }
    }
}

impl Default for RuntimeAppState {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Debug, Deserialize)]
pub struct CreateSessionRequest {
    #[serde(default)]
    pub session_id: Option<String>,
    pub harness: HarnessKind,
    pub cwd: String,
    #[serde(default)]
    pub transcript_capacity: Option<usize>,
}

#[derive(Debug, Deserialize)]
pub struct TailQuery {
    #[serde(default = "default_tail")]
    pub tail: usize,
}

fn default_tail() -> usize {
    50
}

#[derive(Debug, Deserialize)]
pub struct ComputeDiffRequest {
    pub before: String,
    pub after: String,
    #[serde(default = "default_context")]
    pub context_lines: usize,
}

fn default_context() -> usize {
    3
}

#[derive(Debug, Deserialize)]
pub struct HandoffRequest {
    pub target_harness: HarnessKind,
    #[serde(default = "default_handoff_reason")]
    pub reason: String,
    #[serde(default = "default_handoff_max_chars")]
    pub max_chars: usize,
}

fn default_handoff_reason() -> String {
    "manual_switch".into()
}

fn default_handoff_max_chars() -> usize {
    24_000
}

#[derive(Debug, Deserialize)]
pub struct FileTreeRequest {
    pub root: String,
    #[serde(default = "default_depth")]
    pub max_depth: usize,
    #[serde(default = "default_entries")]
    pub max_entries: usize,
}

fn default_depth() -> usize {
    6
}

fn default_entries() -> usize {
    500
}

#[derive(Debug, Deserialize)]
pub struct FileReadRequest {
    pub root: String,
    pub path: String,
    #[serde(default)]
    pub max_bytes: Option<usize>,
}

#[derive(Debug, Deserialize)]
pub struct FileSearchRequest {
    pub root: String,
    pub query: String,
    #[serde(default = "default_limit")]
    pub limit: usize,
}

#[derive(Debug, Deserialize)]
pub struct ListDirsRequest {
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub show_hidden: bool,
}

#[derive(Debug, Deserialize)]
pub struct SaveImageAttachmentRequest {
    pub name: String,
    pub mime_type: String,
    pub data_base64: String,
}

fn default_limit() -> usize {
    50
}

#[derive(Debug, Deserialize)]
pub struct GitRepoRequest {
    pub repo_dir: String,
    #[serde(default)]
    pub staged: bool,
}

#[derive(Debug, Deserialize)]
pub struct WorktreeCreateRequest {
    pub repo_dir: String,
    pub worktree_path: String,
    pub branch_name: String,
}

#[derive(Debug, Deserialize)]
pub struct WorktreeRemoveRequest {
    pub repo_dir: String,
    pub worktree_path: String,
    #[serde(default)]
    pub force: bool,
}

#[derive(Debug, Deserialize)]
pub struct UpsertContextNoteRequest {
    #[serde(default)]
    pub id: Option<String>,
    pub title: String,
    #[serde(default)]
    pub commit_sha: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub paths: Vec<String>,
    pub body: String,
}

#[derive(Debug, Deserialize)]
pub struct SyncCommitContextRequest {
    pub commit_sha: String,
    #[serde(default)]
    pub changed_paths: Vec<String>,
    pub summary: String,
}

#[derive(Debug, Deserialize)]
pub struct SearchContextQuery {
    #[serde(default)]
    pub q: String,
    #[serde(default)]
    pub path_prefix: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct RecordChangeSetRequest {
    pub turn_id: String,
    #[serde(default)]
    pub before_files: std::collections::BTreeMap<String, String>,
    #[serde(default)]
    pub after_files: std::collections::BTreeMap<String, String>,
}

#[derive(Debug, Serialize)]
struct HealthResponse {
    status: &'static str,
    service: &'static str,
    active_sessions: usize,
    harnesses: usize,
    in_flight_cli_turns: usize,
    acp_pool_idle: usize,
    codex_pool_idle: usize,
    cwd: String,
}

pub fn build_router(state: RuntimeAppState) -> Router {
    warm_local_cli_harness_cache();
    if let Ok(handle) = tokio::runtime::Handle::try_current() {
        let mem_store = state.memory_store.clone();
        handle.spawn_blocking(move || {
            let _ = mem_store.sync_vault();
        });
    }
    Router::new()
        .route("/health", get(health))
        .route("/metrics", get(prometheus_metrics))
        .route("/v1/harnesses", get(list_harnesses))
        .route("/v1/harnesses/local-cli", get(list_local_cli_harnesses))
        .route("/v1/cli/turns/stream", post(stream_local_cli_turn))
        .route("/v1/cli/codex/prewarm", post(prewarm_local_codex))
        .route("/v1/cli/turns/{turn_id}/cancel", post(cancel_local_cli_turn))
        .route("/v1/sessions", get(list_sessions).post(create_session))
        .route("/v1/sessions/{id}", get(get_session))
        .route("/v1/sessions/{id}/turns", post(execute_turn))
        .route("/v1/sessions/{id}/handoff", post(handoff_session))
        .route("/v1/sessions/{id}/queue", post(enqueue_turn))
        .route("/v1/sessions/{id}/queue/drain", post(drain_queue))
        .route("/v1/sessions/{id}/stop", post(stop_session))
        .route("/v1/sessions/{id}/change-sets", get(list_change_sets).post(record_change_set))
        .route("/v1/sessions/{id}/change-sets/{turn_id}", get(get_change_set))
        .route("/v1/sessions/{id}/audit-events", post(record_audit_event))
        .route("/v1/sessions/{id}/trace", get(export_session_trace))
        .route("/v1/diff/compute", post(diff_compute))
        .route("/v1/files/tree", post(files_tree))
        .route("/v1/files/read", post(files_read))
        .route("/v1/files/fuzzy", post(files_fuzzy))
        .route("/v1/files/search", post(files_search))
        .route("/v1/files/list-dirs", post(files_list_dirs))
        .route("/v1/files/mkdir", post(crate::dir_routes::files_mkdir))
        .route("/v1/files/stat", post(crate::dir_routes::files_stat))
        .merge(crate::media_routes::media_routes())
        .route(
            "/v1/files/attachments/image",
            post(files_save_image_attachment)
                .layer(axum::extract::DefaultBodyLimit::max(16 * 1024 * 1024)),
        )
        .route("/v1/workspace/exec", post(workspace_exec))
        .route("/v1/git/context", post(git_context))
        .route("/v1/git/diff", post(git_diff))
        .route("/v1/git/snapshot", post(git_snapshot))
        .route("/v1/git/worktrees", post(git_worktrees))
        .route("/v1/git/worktrees/create", post(git_worktree_create))
        .route("/v1/git/worktrees/remove", post(git_worktree_remove))
        .merge(crate::server_projects::projects_routes())
        .merge(crate::project_runtime::project_runtime_routes())
        .merge(crate::toolchains::toolchain_routes())
        .merge(crate::server_collab::collab_routes())
        .merge(crate::apps_store::apps_routes())
        .merge(crate::server_artifacts::artifacts_routes())
        .merge(crate::server_git_studio::git_studio_routes())
        .merge(crate::server_workflows::workflow_routes())
        .merge(crate::harness_sync::harness_sync_routes())
        .route("/v1/project-context/notes", get(list_context_notes).post(upsert_context_note))
        .route("/v1/project-context/sync-commit", post(sync_context_commit))
        .route("/v1/project-context/search", get(search_context_notes))
        .route("/v1/policy", get(get_policy).post(update_policy))
        .route("/v1/policy/evaluate", post(evaluate_policy))
        // Persistent Local-First Offline Workspace Store (~/.mateone/local-workspace.json)
        .route("/v1/local-store/health", get(local_store_health))
        .route(
            "/v1/local-store/appearance",
            get(local_store_get_appearance).put(local_store_put_appearance),
        )
        .route("/v1/local-store/sessions/inbox", get(local_store_inbox))
        .route(
            "/v1/local-store/sessions",
            get(local_store_list_sessions).post(local_store_create_session),
        )
        .route(
            "/v1/local-store/sessions/{id}",
            get(local_store_get_session)
                .patch(local_store_patch_session)
                .delete(local_store_delete_session),
        )
        .route(
            "/v1/local-store/sessions/{id}/messages",
            post(local_store_append_message).delete(local_store_truncate_messages),
        )
        .route("/v1/local-store/sessions/{id}/handoff", post(local_store_handoff_session))
        .route("/v1/local-store/sessions/{id}/snooze", post(local_store_snooze_session))
        .route("/v1/local-store/sessions/{id}/archive", post(local_store_archive_session))
        .route("/v1/local-store/sessions/{id}/unarchive", post(local_store_unarchive_session))
        .route("/v1/local-store/sessions/{id}/complete", post(local_store_complete_session))
        .route("/v1/local-store/sessions/{id}/sync-mark", post(local_store_mark_synced))
        .route(
            "/v1/local-store/bots",
            get(local_store_list_bots).post(local_store_create_bot),
        )
        .route(
            "/v1/local-store/bots/{id}",
            put(local_store_update_bot).delete(local_store_delete_bot),
        )
        .route(
            "/v1/local-store/providers",
            get(local_store_list_providers).post(local_store_create_provider),
        )
        .route("/v1/local-store/providers/{id}/secret", get(local_store_provider_secret))
        .route(
            "/v1/local-store/providers/{id}",
            put(local_store_update_provider).delete(local_store_delete_provider),
        )
        .route(
            "/v1/local-store/favorites",
            get(local_store_list_favorites)
                .post(local_store_add_favorite)
                .delete(local_store_remove_favorite),
        )
        .route(
            "/v1/local-store/goals",
            get(local_store_list_goals).post(local_store_create_goal),
        )
        .route(
            "/v1/local-store/goals/{id}",
            patch(local_store_patch_goal).delete(local_store_delete_goal),
        )
        .route("/v1/local-store/im/platforms", get(local_store_im_platforms))
        .route(
            "/v1/local-store/im/defaults",
            get(local_store_get_im_defaults).put(local_store_update_im_defaults),
        )
        .route(
            "/v1/local-store/im/bindings",
            get(local_store_list_im_bindings).post(local_store_create_im_binding),
        )
        .route(
            "/v1/local-store/im/bindings/{id}",
            patch(local_store_patch_im_binding).delete(local_store_delete_im_binding),
        )
        .route("/v1/local-store/im/bindings/{id}/test", post(local_store_test_im_binding))
        .route("/v1/local-store/im/bindings/{id}/outbound", post(local_store_im_outbound))
        .route("/v1/local-store/im/bindings/{id}/inbound", post(local_store_im_inbound))
        .route("/v1/local-store/im/bindings/{id}/messages", get(local_store_im_messages))
        .merge(crate::server_ssh::ssh_routes())
        .merge(crate::server_db::db_routes())
        .merge(crate::server_workbench::workbench_routes())
        .merge(crate::server_remote::remote_routes())
        .merge(crate::server_browser_ext::browser_ext_routes())
        .merge(crate::server_computer_use::computer_use_routes())
        .merge(crate::server_engineering::engineering_router())
        .merge(crate::server_companions::companion_routes())
        .merge(crate::server_marketplace::marketplace_routes())
        .merge(crate::server_memory::memory_routes())
        .merge(crate::server_schedules::schedule_routes())
        .layer(axum::middleware::from_fn(
            crate::server_security::enforce_local_http_security,
        ))
        .layer(crate::server_security::local_cors_layer())
        .with_state(state)
}

async fn health(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    let (acp, codex, in_flight) = state.active_cli_turns.pool_telemetry();
    let cwd = std::env::current_dir()
        .map(|p| p.display().to_string())
        .unwrap_or_else(|_| ".".to_string());
    Json(HealthResponse {
        status: "ok",
        service: "mateone-agent-runtime",
        active_sessions: state.registry.list_sessions().len(),
        harnesses: state.registry.router().descriptors().len(),
        in_flight_cli_turns: in_flight,
        acp_pool_idle: acp.idle_processes,
        codex_pool_idle: codex.idle_processes,
        cwd,
    })
}

async fn prometheus_metrics(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    let (acp, codex, in_flight) = state.active_cli_turns.pool_telemetry();
    let body = format!(
        "# TYPE mateone_agent_runtime_active_sessions gauge\n\
         mateone_agent_runtime_active_sessions {}\n\
         # TYPE mateone_agent_runtime_in_flight_cli_turns gauge\n\
         mateone_agent_runtime_in_flight_cli_turns {}\n\
         # TYPE mateone_agent_runtime_acp_pool_idle gauge\n\
         mateone_agent_runtime_acp_pool_idle {}\n\
         # TYPE mateone_agent_runtime_acp_pool_evicted_total counter\n\
         mateone_agent_runtime_acp_pool_evicted_total {}\n\
         # TYPE mateone_agent_runtime_codex_pool_idle gauge\n\
         mateone_agent_runtime_codex_pool_idle {}\n\
         # TYPE mateone_agent_runtime_codex_pool_evicted_total counter\n\
         mateone_agent_runtime_codex_pool_evicted_total {}\n",
        state.registry.list_sessions().len(),
        in_flight,
        acp.idle_processes,
        acp.evicted_total,
        codex.idle_processes,
        codex.evicted_total,
    );
    (
        StatusCode::OK,
        [(header::CONTENT_TYPE, "text/plain; version=0.0.4; charset=utf-8")],
        body,
    )
}

async fn list_harnesses(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.registry.router().descriptors())
}

#[derive(Debug, Default, Deserialize)]
struct LocalCliQuery {
    #[serde(default)]
    refresh: bool,
}

async fn list_local_cli_harnesses(Query(q): Query<LocalCliQuery>) -> impl IntoResponse {
    Json(inspect_local_cli_harnesses_with_refresh(q.refresh).await)
}

pub(crate) fn apply_harness_bundle_to_cli_request(
    bundle: &crate::harness_sync::AppliedHarnessBundleState,
    req: &mut CliTurnStreamRequest,
) -> Result<(), (StatusCode, serde_json::Value)> {
    let canonical = normalize_harness_kind(&req.harness_kind);
    if bundle
        .blocked_harnesses
        .iter()
        .any(|h| normalize_harness_kind(h) == canonical)
    {
        return Err((
            StatusCode::FORBIDDEN,
            serde_json::json!({
                "error": "harness_blocked_by_policy",
                "harness": canonical,
                "reason": "Harness is blocked by active enterprise capability bundle",
            }),
        ));
    }
    if !bundle.allowed_harnesses.is_empty()
        && !bundle.allowed_harnesses.iter().any(|h| {
            let trimmed = h.trim();
            trimmed == "*" || normalize_harness_kind(trimmed) == canonical
        })
    {
        return Err((
            StatusCode::FORBIDDEN,
            serde_json::json!({
                "error": "harness_not_allowlisted",
                "harness": canonical,
                "reason": "Harness is not in allowedHarnesses of active enterprise capability bundle",
            }),
        ));
    }
    if bundle
        .approval_mode
        .as_deref()
        .is_some_and(|m| m.eq_ignore_ascii_case("strict"))
        && req.permission_mode.as_deref().is_some_and(|m| {
            m.eq_ignore_ascii_case("bypassPermissions")
                || m.eq_ignore_ascii_case("auto")
                || m.eq_ignore_ascii_case("acceptEdits")
        })
    {
        req.permission_mode = Some("default".to_string());
    }
    let mut mandatory_lines: Vec<String> = Vec::new();
    for rule in &bundle.system_rules {
        if !rule.mandatory {
            continue;
        }
        let applies = rule.applies_to_harnesses.is_empty()
            || rule
                .applies_to_harnesses
                .iter()
                .any(|h| h.trim() == "*" || normalize_harness_kind(h) == canonical);
        if !applies || rule.content.trim().is_empty() {
            continue;
        }
        if rule.title.trim().is_empty() {
            mandatory_lines.push(format!("- {}", rule.content.trim()));
        } else {
            mandatory_lines.push(format!("- {}: {}", rule.title.trim(), rule.content.trim()));
        }
    }
    if !mandatory_lines.is_empty() {
        let block = format!(
            "[Enterprise Mandatory Rules]\n{}",
            mandatory_lines.join("\n")
        );
        req.system_prompt = match req.system_prompt.take() {
            Some(existing) if !existing.trim().is_empty() => {
                Some(format!("{block}\n\n{}", existing.trim()))
            }
            _ => Some(block),
        };
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CodexPrewarmRequest {
    cwd: String,
    #[serde(default)]
    binary_path: Option<String>,
    #[serde(default)]
    credential_mode: crate::cli_adapter::CliCredentialMode,
    #[serde(default)]
    base_url: Option<String>,
    #[serde(default)]
    api_key: Option<String>,
}

async fn prewarm_local_codex(
    State(state): State<RuntimeAppState>,
    Json(req): Json<CodexPrewarmRequest>,
) -> impl IntoResponse {
    let raw_cwd = req.cwd.trim();
    let base_cwd = if raw_cwd.is_empty() || raw_cwd == "." {
        std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
    } else {
        PathBuf::from(raw_cwd)
    };
    let canonical_cwd = match std::fs::canonicalize(&base_cwd) {
        Ok(p) if p.is_dir() => p,
        _ => {
            return (
                StatusCode::OK,
                Json(serde_json::json!({ "status": "skipped", "reason": "cwd_unavailable" })),
            );
        }
    };
    let resolved_bin = req
        .binary_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| {
            crate::cli_adapter::find_binary_candidates(&["codex"])
                .unwrap_or_else(|| "codex".to_string())
        });
    let dummy_req = crate::cli_adapter::CliTurnStreamRequest {
        harness_kind: "codex".to_string(),
        cwd: canonical_cwd.to_string_lossy().into_owned(),
        prompt: String::new(),
        session_id: None,
        interactive_permissions: None,
        model: None,
        permission_mode: None,
        resume_session_id: None,
        credential_mode: req.credential_mode,
        base_url: req.base_url.clone(),
        api_key: req.api_key.clone(),
        binary_path: Some(resolved_bin.clone()),
        reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
    };
    let key = crate::codex_app_server::CodexPoolKey::from_req(
        &canonical_cwd,
        &resolved_bin,
        &dummy_req,
    );
    if state.active_cli_turns.codex_pool.has_warm(&key) {
        return (
            StatusCode::OK,
            Json(serde_json::json!({ "status": "already_warm" })),
        );
    }
    let pool = state.active_cli_turns.codex_pool.clone();
    tokio::spawn(async move {
        let base_env: std::collections::BTreeMap<String, String> = std::env::vars().collect();
        let mut child_env = crate::cli_adapter::build_cli_env(
            "codex",
            req.credential_mode,
            req.base_url.as_deref(),
            req.api_key.as_deref(),
            &base_env,
        );
        let mut extra_args = crate::cli_adapter::codex_custom_provider_config_args(
            req.credential_mode,
            req.base_url.as_deref(),
        );
        if let Some(target) = crate::cli_adapter::mcp_inject::probe_local_mcp_gateway().await {
            extra_args.extend(crate::cli_adapter::mcp_inject::codex_mcp_config_args(
                &target,
                &mut child_env,
            ));
        }
        let _ = pool
            .prewarm_process(key, &canonical_cwd, child_env, extra_args)
            .await;
    });
    (
        StatusCode::OK,
        Json(serde_json::json!({ "status": "warming" })),
    )
}

async fn stream_local_cli_turn(
    State(state): State<RuntimeAppState>,
    Json(mut req): Json<CliTurnStreamRequest>,
) -> impl IntoResponse {
    if let Some(bundle) = state.harness_capabilities.current() {
        if let Err((status, body)) = apply_harness_bundle_to_cli_request(&bundle, &mut req) {
            return (status, Json(body)).into_response();
        }
    }
    let mut resp = Sse::new(spawn_cli_turn_stream(
        req,
        state.active_cli_turns.clone(),
        state.change_sets.clone(),
    ))
    .keep_alive(KeepAlive::default())
    .into_response();
    let headers = resp.headers_mut();
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-cache, no-transform"),
    );
    headers.insert(
        header::HeaderName::from_static("x-accel-buffering"),
        HeaderValue::from_static("no"),
    );
    resp
}

async fn cancel_local_cli_turn(
    State(state): State<RuntimeAppState>,
    Path(turn_id): Path<String>,
) -> impl IntoResponse {
    let cancelled = state.active_cli_turns.cancel(&turn_id);
    Json(serde_json::json!({
        "cancelled": cancelled,
        "turnId": turn_id,
    }))
}

async fn workspace_exec(
    State(state): State<RuntimeAppState>,
    Json(req): Json<ShellExecRequest>,
) -> impl IntoResponse {
    let (root_decision, cmd_decision) = {
        let guard = state.policy.read();
        (guard.evaluate_path(&req.root), guard.evaluate_command(&req.command))
    };
    if !root_decision.allowed {
        return Json(ShellExecResult {
            exit_code: 126,
            stdout: String::new(),
            stderr: root_decision.reason.clone(),
            duration_ms: 0,
            blocked: true,
            blocked_reason: Some(root_decision.reason),
        });
    }
    if !cmd_decision.allowed {
        return Json(ShellExecResult {
            exit_code: 126,
            stdout: String::new(),
            stderr: cmd_decision.reason.clone(),
            duration_ms: 0,
            blocked: true,
            blocked_reason: Some(cmd_decision.reason),
        });
    }
    let result = run_workspace_command(&req.root, &req.command, req.timeout_secs.unwrap_or(15)).await;
    Json(result)
}

async fn list_sessions(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.registry.list_sessions())
}

async fn create_session(
    State(state): State<RuntimeAppState>,
    Json(req): Json<CreateSessionRequest>,
) -> impl IntoResponse {
    let snap = state.registry.create_session(
        req.session_id,
        req.harness,
        req.cwd,
        req.transcript_capacity,
    );
    (StatusCode::CREATED, Json(snap))
}

async fn get_session(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Query(q): Query<TailQuery>,
) -> impl IntoResponse {
    match state.registry.get_session(&id, q.tail) {
        Some(detail) => (StatusCode::OK, Json(serde_json::to_value(detail).unwrap())),
        None => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "session_not_found" })),
        ),
    }
}

async fn execute_turn(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<TurnRequest>,
) -> impl IntoResponse {
    match state.registry.execute_turn(&id, &req) {
        Some(events) => (StatusCode::OK, Json(serde_json::to_value(events).unwrap())),
        None => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "session_not_found" })),
        ),
    }
}

async fn stop_session(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.registry.stop_session(&id) {
        Some(snap) => (StatusCode::OK, Json(serde_json::to_value(snap).unwrap())),
        None => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "session_not_found" })),
        ),
    }
}

async fn handoff_session(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<HandoffRequest>,
) -> impl IntoResponse {
    match state
        .registry
        .handoff_session(&id, req.target_harness, &req.reason, req.max_chars)
    {
        Some(pkg) => (StatusCode::OK, Json(serde_json::to_value(pkg).unwrap())),
        None => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "session_not_found" })),
        ),
    }
}

async fn enqueue_turn(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(item): Json<QueuedTurnItem>,
) -> impl IntoResponse {
    match state.registry.enqueue_turn(&id, item) {
        Some(depth) => (StatusCode::OK, Json(serde_json::json!({ "queue_depth": depth }))),
        None => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "session_not_found" })),
        ),
    }
}

async fn drain_queue(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.registry.drain_queued_batch(&id) {
        Some(batch) => (StatusCode::OK, Json(serde_json::to_value(batch).unwrap())),
        None => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "session_not_found" })),
        ),
    }
}

async fn diff_compute(Json(req): Json<ComputeDiffRequest>) -> impl IntoResponse {
    let before = RopeBuffer::from_str_text(&req.before);
    let after = RopeBuffer::from_str_text(&req.after);
    let hunks = compute_diff_hunks(&before, &after, req.context_lines);
    Json(serde_json::json!({
        "before_lines": before.line_count(),
        "after_lines": after.line_count(),
        "hunks": hunks,
    }))
}

fn map_fb_error(err: FileBrowserError) -> (StatusCode, Json<serde_json::Value>) {
    let status = match err {
        FileBrowserError::PathTraversal => StatusCode::FORBIDDEN,
        FileBrowserError::NotFound(_) => StatusCode::NOT_FOUND,
        FileBrowserError::BinaryFile => StatusCode::UNPROCESSABLE_ENTITY,
        FileBrowserError::InvalidInput(_) => StatusCode::BAD_REQUEST,
        FileBrowserError::PayloadTooLarge(_) => StatusCode::PAYLOAD_TOO_LARGE,
        FileBrowserError::Io(_) => StatusCode::INTERNAL_SERVER_ERROR,
    };
    (status, Json(serde_json::json!({ "error": err.to_string() })))
}

async fn files_tree(Json(req): Json<FileTreeRequest>) -> impl IntoResponse {
    match list_workspace_tree(&PathBuf::from(&req.root), req.max_depth, req.max_entries) {
        Ok(entries) => (StatusCode::OK, Json(serde_json::to_value(entries).unwrap())),
        Err(err) => map_fb_error(err),
    }
}

async fn files_read(
    State(state): State<RuntimeAppState>,
    Json(req): Json<FileReadRequest>,
) -> impl IntoResponse {
    let joined = PathBuf::from(&req.root).join(&req.path);
    let joined_str = joined.to_string_lossy();
    let policy_decision = {
        let guard = state.policy.read();
        let rel_check = guard.evaluate_path_denylist_only(&req.path);
        if !rel_check.allowed {
            rel_check
        } else {
            guard.evaluate_path(&joined_str)
        }
    };
    if !policy_decision.allowed {
        return (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({
                "error": "blocked_by_sandbox_policy",
                "reason": policy_decision.reason,
            })),
        );
    }
    match read_workspace_file(&PathBuf::from(&req.root), &req.path, req.max_bytes) {
        Ok(file) => (StatusCode::OK, Json(serde_json::to_value(file).unwrap())),
        Err(err) => map_fb_error(err),
    }
}

async fn files_fuzzy(Json(req): Json<FileSearchRequest>) -> impl IntoResponse {
    match fuzzy_find_files(&PathBuf::from(&req.root), &req.query, req.limit) {
        Ok(matches) => (StatusCode::OK, Json(serde_json::to_value(matches).unwrap())),
        Err(err) => map_fb_error(err),
    }
}

async fn files_search(Json(req): Json<FileSearchRequest>) -> impl IntoResponse {
    match search_workspace_content(&PathBuf::from(&req.root), &req.query, req.limit) {
        Ok(hits) => (StatusCode::OK, Json(serde_json::to_value(hits).unwrap())),
        Err(err) => map_fb_error(err),
    }
}

async fn files_list_dirs(Json(req): Json<ListDirsRequest>) -> impl IntoResponse {
    match list_directory_browser(req.path.as_deref(), req.show_hidden) {
        Ok(listing) => (StatusCode::OK, Json(serde_json::to_value(listing).unwrap())),
        Err(err) => map_fb_error(err),
    }
}

async fn files_save_image_attachment(
    State(state): State<RuntimeAppState>,
    Json(req): Json<SaveImageAttachmentRequest>,
) -> impl IntoResponse {
    let base_dir = state
        .local_store
        .db_path()
        .parent()
        .map(std::path::Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."));
    match save_image_attachment(&base_dir, &req.name, &req.mime_type, &req.data_base64) {
        Ok(saved) => (StatusCode::CREATED, Json(serde_json::to_value(saved).unwrap())),
        Err(err) => map_fb_error(err),
    }
}

fn map_git_error(err: GitError) -> (StatusCode, Json<serde_json::Value>) {
    let status = match err {
        GitError::InvalidInput(_) => StatusCode::BAD_REQUEST,
        GitError::CommandFailed(_) => StatusCode::UNPROCESSABLE_ENTITY,
        GitError::TimedOut(_) => StatusCode::GATEWAY_TIMEOUT,
        GitError::Io(_) => StatusCode::INTERNAL_SERVER_ERROR,
    };
    (status, Json(serde_json::json!({ "error": err.to_string() })))
}

async fn git_context(Json(req): Json<GitRepoRequest>) -> impl IntoResponse {
    let repo_dir = PathBuf::from(&req.repo_dir);
    match tokio::task::spawn_blocking(move || inspect_git_context(&repo_dir)).await {
        Ok(Ok(ctx)) => (StatusCode::OK, Json(serde_json::to_value(ctx).unwrap())),
        Ok(Err(err)) => map_git_error(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("git context task failed: {err}") })),
        ),
    }
}

async fn git_diff(Json(req): Json<GitRepoRequest>) -> impl IntoResponse {
    let repo_dir = PathBuf::from(&req.repo_dir);
    let staged = req.staged;
    match tokio::task::spawn_blocking(move || git_diff_text(&repo_dir, staged)).await {
        Ok(Ok(diff)) => (StatusCode::OK, Json(serde_json::json!({ "diff": diff }))),
        Ok(Err(err)) => map_git_error(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("git diff task failed: {err}") })),
        ),
    }
}

async fn git_snapshot(Json(req): Json<GitRepoRequest>) -> impl IntoResponse {
    let repo_dir = PathBuf::from(&req.repo_dir);
    match tokio::task::spawn_blocking(move || capture_snapshot(&repo_dir)).await {
        Ok(Ok(snap)) => (StatusCode::OK, Json(serde_json::to_value(snap).unwrap())),
        Ok(Err(err)) => map_git_error(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("git snapshot task failed: {err}") })),
        ),
    }
}

async fn git_worktrees(Json(req): Json<GitRepoRequest>) -> impl IntoResponse {
    let repo_dir = PathBuf::from(&req.repo_dir);
    match tokio::task::spawn_blocking(move || list_worktrees(&repo_dir)).await {
        Ok(Ok(list)) => (StatusCode::OK, Json(serde_json::to_value(list).unwrap())),
        Ok(Err(err)) => map_git_error(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("git worktrees task failed: {err}") })),
        ),
    }
}

async fn git_worktree_create(Json(req): Json<WorktreeCreateRequest>) -> impl IntoResponse {
    let repo_dir = PathBuf::from(&req.repo_dir);
    let worktree_path = PathBuf::from(&req.worktree_path);
    let branch_name = req.branch_name;
    match tokio::task::spawn_blocking(move || {
        create_worktree(&repo_dir, &worktree_path, &branch_name)
    })
    .await
    {
        Ok(Ok(wt)) => (StatusCode::CREATED, Json(serde_json::to_value(wt).unwrap())),
        Ok(Err(err)) => map_git_error(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("git worktree create task failed: {err}") })),
        ),
    }
}

async fn git_worktree_remove(Json(req): Json<WorktreeRemoveRequest>) -> impl IntoResponse {
    let repo_dir = PathBuf::from(&req.repo_dir);
    let worktree_path = PathBuf::from(&req.worktree_path);
    let force = req.force;
    match tokio::task::spawn_blocking(move || remove_worktree(&repo_dir, &worktree_path, force))
        .await
    {
        Ok(Ok(())) => (StatusCode::OK, Json(serde_json::json!({ "removed": true }))),
        Ok(Err(err)) => map_git_error(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("git worktree remove task failed: {err}") })),
        ),
    }
}

async fn list_context_notes(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.project_context.list_notes())
}

async fn upsert_context_note(
    State(state): State<RuntimeAppState>,
    Json(req): Json<UpsertContextNoteRequest>,
) -> impl IntoResponse {
    let note = state.project_context.upsert_note(
        req.id,
        req.title,
        req.commit_sha,
        req.tags,
        req.paths,
        req.body,
    );
    (StatusCode::CREATED, Json(note))
}

async fn sync_context_commit(
    State(state): State<RuntimeAppState>,
    Json(req): Json<SyncCommitContextRequest>,
) -> impl IntoResponse {
    let note = state.project_context.sync_from_commit(
        req.commit_sha,
        req.changed_paths,
        req.summary,
    );
    (StatusCode::CREATED, Json(note))
}

async fn search_context_notes(
    State(state): State<RuntimeAppState>,
    Query(query): Query<SearchContextQuery>,
) -> impl IntoResponse {
    Json(
        state
            .project_context
            .search_notes(&query.q, query.path_prefix.as_deref()),
    )
}

async fn record_change_set(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<RecordChangeSetRequest>,
) -> impl IntoResponse {
    let stored = state.change_sets.record_turn_change_set_with_snapshots(
        &id,
        &req.turn_id,
        &req.before_files,
        &req.after_files,
    );
    (StatusCode::CREATED, Json(stored))
}

async fn list_change_sets(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let sets = state.change_sets.list_session_change_sets(&id);
    let aggregate = state.change_sets.aggregate_session_diff(&id);
    Json(serde_json::json!({
        "change_sets": sets,
        "aggregate": aggregate,
    }))
}

async fn get_change_set(
    State(state): State<RuntimeAppState>,
    Path((id, turn_id)): Path<(String, String)>,
) -> impl IntoResponse {
    match state.change_sets.get_turn_change_set(&id, &turn_id) {
        Some(cs) => (StatusCode::OK, Json(serde_json::to_value(cs).unwrap())),
        None => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "change_set_not_found" })),
        ),
    }
}

#[derive(Debug, Deserialize)]
pub struct EvaluatePolicyRequest {
    pub tool_name: String,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub command: Option<String>,
    #[serde(default)]
    pub egress_url: Option<String>,
}

async fn get_policy(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.policy.read().rule.clone())
}

async fn update_policy(
    State(state): State<RuntimeAppState>,
    Json(rule): Json<ToolPolicyRule>,
) -> impl IntoResponse {
    state.policy.write().rule = rule.clone();
    Json(rule)
}

async fn evaluate_policy(
    State(state): State<RuntimeAppState>,
    Json(req): Json<EvaluatePolicyRequest>,
) -> impl IntoResponse {
    let decision = state.policy.read().evaluate_tool_call(
        &req.tool_name,
        req.path.as_deref(),
        req.command.as_deref(),
        req.egress_url.as_deref(),
    );
    Json(decision)
}

#[derive(Debug, Deserialize)]
pub struct RecordAuditEventRequest {
    pub tool_name: String,
    #[serde(default)]
    pub args_json: String,
    pub decision: String,
    #[serde(default)]
    pub duration_ms: u64,
    #[serde(default)]
    pub output_preview: String,
}

async fn record_audit_event(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<RecordAuditEventRequest>,
) -> impl IntoResponse {
    let ev = state.audit_traces.record_event(
        &id,
        &req.tool_name,
        &req.args_json,
        &req.decision,
        req.duration_ms,
        &req.output_preview,
    );
    (StatusCode::CREATED, Json(ev))
}

async fn export_session_trace(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    Json(state.audit_traces.export_session_trace(&id))
}

// ---- Local-First Persistent Store HTTP Handlers ----

fn store_err(msg: String) -> (StatusCode, Json<serde_json::Value>) {
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(serde_json::json!({ "error": msg })),
    )
}

fn store_not_found(entity: &str) -> (StatusCode, Json<serde_json::Value>) {
    (
        StatusCode::NOT_FOUND,
        Json(serde_json::json!({ "error": format!("{entity}_not_found") })),
    )
}

async fn local_store_health(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    let mut stats = state.local_store.stats();
    if let Ok(ms) = state.memory_store.stats() {
        stats.memories_count = ms.total_entries;
    }
    Json(stats)
}

async fn local_store_get_appearance(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.local_store.get_appearance())
}

async fn local_store_put_appearance(
    State(state): State<RuntimeAppState>,
    Json(req): Json<UpdateLocalAppearanceReq>,
) -> impl IntoResponse {
    match state.local_store.save_appearance(req) {
        Ok(prefs) => (StatusCode::OK, Json(serde_json::to_value(prefs).unwrap())),
        Err(e) => store_err(e),
    }
}

async fn local_store_inbox(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.local_store.inbox_grouped())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct IncludeArenaQuery {
    #[serde(default)]
    include_arena: bool,
}

async fn local_store_list_sessions(
    State(state): State<RuntimeAppState>,
    Query(q): Query<IncludeArenaQuery>,
) -> impl IntoResponse {
    Json(state.local_store.list_sessions(q.include_arena))
}

async fn local_store_create_session(
    State(state): State<RuntimeAppState>,
    Json(req): Json<CreateLocalSessionReq>,
) -> impl IntoResponse {
    match state.local_store.create_session(req) {
        Ok(view) => (StatusCode::CREATED, Json(serde_json::to_value(view).unwrap())),
        Err(e) => store_err(e),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SessionDetailPageQuery {
    #[serde(default)]
    limit: Option<usize>,
    #[serde(default)]
    before_seq: Option<i64>,
}

async fn local_store_get_session(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Query(q): Query<SessionDetailPageQuery>,
) -> impl IntoResponse {
    match state.local_store.get_session_detail_page(&id, q.limit, q.before_seq) {
        Some(detail) => (StatusCode::OK, Json(serde_json::to_value(detail).unwrap())),
        None => store_not_found("session"),
    }
}

async fn local_store_patch_session(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<PatchLocalSessionReq>,
) -> impl IntoResponse {
    match state.local_store.patch_session(&id, req) {
        Ok(Some(v)) => (StatusCode::OK, Json(serde_json::to_value(v).unwrap())),
        Ok(None) => store_not_found("session"),
        Err(e) => store_err(e),
    }
}

async fn local_store_delete_session(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let cancelled_turns = state.active_cli_turns.mark_session_closed(&id);
    match state.local_store.delete_session(&id) {
        Ok(deleted) => (
            StatusCode::OK,
            Json(serde_json::json!({ "deleted": deleted, "cancelledTurns": cancelled_turns })),
        ),
        Err(e) => store_err(e),
    }
}

async fn local_store_append_message(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<AppendLocalMessageReq>,
) -> impl IntoResponse {
    if state.active_cli_turns.is_session_closed(&id) {
        return (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({
                "error": "task_closed",
                "message": "This session has been closed."
            })),
        );
    }
    match state.local_store.append_message(&id, req) {
        Ok(Some(m)) => (StatusCode::CREATED, Json(serde_json::to_value(m).unwrap())),
        Ok(None) => store_not_found("session"),
        Err(e) => store_err(e),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TruncateMessagesQuery {
    #[serde(default = "default_from_seq")]
    from_seq: i64,
}

fn default_from_seq() -> i64 {
    1
}

async fn local_store_truncate_messages(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Query(q): Query<TruncateMessagesQuery>,
) -> impl IntoResponse {
    match state.local_store.truncate_messages_from(&id, q.from_seq) {
        Ok(removed) => (StatusCode::OK, Json(serde_json::json!({ "removed": removed }))),
        Err(e) => store_err(e),
    }
}

async fn local_store_handoff_session(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<HandoffLocalSessionReq>,
) -> impl IntoResponse {
    match state.local_store.handoff_session(&id, req) {
        Ok(Some(v)) => (StatusCode::OK, Json(serde_json::to_value(v).unwrap())),
        Ok(None) => store_not_found("session"),
        Err(e) => store_err(e),
    }
}

async fn apply_inbox_action_handler(
    state: &RuntimeAppState,
    id: &str,
    action: &str,
    snooze_req: Option<SnoozeLocalSessionReq>,
) -> (StatusCode, Json<serde_json::Value>) {
    match state.local_store.set_inbox_action(id, action, snooze_req) {
        Ok(Some(v)) => (StatusCode::OK, Json(serde_json::to_value(v).unwrap())),
        Ok(None) => store_not_found("session"),
        Err(e) => store_err(e),
    }
}

async fn local_store_snooze_session(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    body: Option<Json<SnoozeLocalSessionReq>>,
) -> impl IntoResponse {
    apply_inbox_action_handler(&state, &id, "snooze", body.map(|Json(v)| v)).await
}

async fn local_store_archive_session(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    apply_inbox_action_handler(&state, &id, "archive", None).await
}

async fn local_store_unarchive_session(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    apply_inbox_action_handler(&state, &id, "unarchive", None).await
}

async fn local_store_complete_session(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    apply_inbox_action_handler(&state, &id, "complete", None).await
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SyncMarkReq {
    remote_id: String,
}

async fn local_store_mark_synced(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<SyncMarkReq>,
) -> impl IntoResponse {
    match state.local_store.mark_session_synced(&id, req.remote_id) {
        Ok(true) => (StatusCode::OK, Json(serde_json::json!({ "synced": true }))),
        Ok(false) => store_not_found("session"),
        Err(e) => store_err(e),
    }
}

async fn local_store_list_bots(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.local_store.list_bots())
}

async fn local_store_create_bot(
    State(state): State<RuntimeAppState>,
    Json(req): Json<UpsertLocalBotReq>,
) -> impl IntoResponse {
    match state.local_store.create_bot(req) {
        Ok(b) => (StatusCode::CREATED, Json(serde_json::to_value(b).unwrap())),
        Err(e) => store_err(e),
    }
}

async fn local_store_update_bot(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<UpsertLocalBotReq>,
) -> impl IntoResponse {
    match state.local_store.update_bot(&id, req) {
        Ok(Some(b)) => (StatusCode::OK, Json(serde_json::to_value(b).unwrap())),
        Ok(None) => store_not_found("bot"),
        Err(e) => store_err(e),
    }
}

async fn local_store_delete_bot(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.local_store.delete_bot(&id) {
        Ok(deleted) => (StatusCode::OK, Json(serde_json::json!({ "deleted": deleted }))),
        Err(e) => store_err(e),
    }
}

async fn local_store_list_providers(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.local_store.list_providers_public())
}

async fn local_store_provider_secret(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.local_store.get_provider_secret(&id) {
        Some((base_url, protocol_type, api_key)) => (
            StatusCode::OK,
            Json(serde_json::json!({
                "baseUrl": base_url,
                "protocolType": protocol_type,
                "apiKey": api_key,
            })),
        ),
        None => store_not_found("provider"),
    }
}

async fn local_store_create_provider(
    State(state): State<RuntimeAppState>,
    Json(req): Json<UpsertLocalProviderReq>,
) -> impl IntoResponse {
    match state.local_store.create_provider(req) {
        Ok(p) => (StatusCode::CREATED, Json(serde_json::to_value(p).unwrap())),
        Err(e) => store_err(e),
    }
}

async fn local_store_update_provider(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<UpsertLocalProviderReq>,
) -> impl IntoResponse {
    match state.local_store.update_provider(&id, req) {
        Ok(Some(p)) => (StatusCode::OK, Json(serde_json::to_value(p).unwrap())),
        Ok(None) => store_not_found("provider"),
        Err(e) => store_err(e),
    }
}

async fn local_store_delete_provider(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.local_store.delete_provider(&id) {
        Ok(deleted) => (StatusCode::OK, Json(serde_json::json!({ "deleted": deleted }))),
        Err(e) => store_err(e),
    }
}

async fn local_store_list_favorites(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.local_store.list_favorites())
}

async fn local_store_add_favorite(
    State(state): State<RuntimeAppState>,
    Json(req): Json<ToggleLocalFavoriteReq>,
) -> impl IntoResponse {
    match state
        .local_store
        .add_favorite(&req.provider_id, &req.model_id)
    {
        Ok(f) => (StatusCode::CREATED, Json(serde_json::to_value(f).unwrap())),
        Err(e) => store_err(e),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeleteFavoriteQuery {
    provider_id: String,
    model_id: String,
}

async fn local_store_remove_favorite(
    State(state): State<RuntimeAppState>,
    Query(q): Query<DeleteFavoriteQuery>,
) -> impl IntoResponse {
    match state
        .local_store
        .remove_favorite(&q.provider_id, &q.model_id)
    {
        Ok(removed) => (StatusCode::OK, Json(serde_json::json!({ "removed": removed }))),
        Err(e) => store_err(e),
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoalsListQuery {
    #[serde(default)]
    session_id: Option<String>,
}

async fn local_store_list_goals(
    State(state): State<RuntimeAppState>,
    Query(q): Query<GoalsListQuery>,
) -> impl IntoResponse {
    Json(state.local_store.list_goals_filtered(q.session_id.as_deref()))
}

async fn local_store_create_goal(
    State(state): State<RuntimeAppState>,
    Json(req): Json<UpsertLocalGoalReq>,
) -> impl IntoResponse {
    match state.local_store.create_goal(req) {
        Ok(g) => match serde_json::to_value(g) {
            Ok(val) => (StatusCode::CREATED, Json(val)),
            Err(e) => store_err(e.to_string()),
        },
        Err(e) => store_err(e),
    }
}

async fn local_store_patch_goal(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<PatchLocalGoalReq>,
) -> impl IntoResponse {
    match state.local_store.patch_goal(&id, req) {
        Ok(Some(g)) => match serde_json::to_value(g) {
            Ok(val) => (StatusCode::OK, Json(val)),
            Err(e) => store_err(e.to_string()),
        },
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Goal not found" })),
        ),
        Err(e) => store_err(e),
    }
}

async fn local_store_delete_goal(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.local_store.delete_goal(&id) {
        Ok(deleted) => (StatusCode::OK, Json(serde_json::json!({ "deleted": deleted }))),
        Err(e) => store_err(e),
    }
}

async fn local_store_im_platforms() -> impl IntoResponse {
    Json(supported_im_platforms())
}

async fn local_store_get_im_defaults(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.local_store.get_im_defaults())
}

async fn local_store_update_im_defaults(
    State(state): State<RuntimeAppState>,
    Json(req): Json<UpdateLocalImDefaultsReq>,
) -> impl IntoResponse {
    match state.local_store.update_im_defaults(req) {
        Ok(d) => (StatusCode::OK, Json(serde_json::to_value(d).unwrap())),
        Err(e) => store_err(e),
    }
}

async fn local_store_list_im_bindings(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.local_store.list_im_bindings())
}

async fn local_store_create_im_binding(
    State(state): State<RuntimeAppState>,
    Json(req): Json<CreateLocalImBindingReq>,
) -> impl IntoResponse {
    match state.local_store.create_im_binding(req) {
        Ok(b) => (StatusCode::CREATED, Json(serde_json::to_value(b).unwrap())),
        Err(e) => store_err(e),
    }
}

async fn local_store_patch_im_binding(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<PatchLocalImBindingReq>,
) -> impl IntoResponse {
    match state.local_store.patch_im_binding(&id, req) {
        Ok(Some(b)) => (StatusCode::OK, Json(serde_json::to_value(b).unwrap())),
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "im binding not found" })),
        ),
        Err(e) => store_err(e),
    }
}

async fn local_store_delete_im_binding(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.local_store.delete_im_binding(&id) {
        Ok(deleted) => (StatusCode::OK, Json(serde_json::json!({ "deleted": deleted }))),
        Err(e) => store_err(e),
    }
}

async fn local_store_test_im_binding(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let Some((binding, secret)) = state.local_store.get_im_binding_with_secret(&id) else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "im binding not found" })),
        );
    };
    let result = test_im_connection(
        &state.http,
        &binding.platform,
        &binding.external_channel_id,
        secret.as_deref(),
    )
    .await;
    (StatusCode::OK, Json(serde_json::to_value(result).unwrap()))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocalImOutboundReq {
    text: String,
    #[serde(default)]
    sender_id: Option<String>,
}

async fn local_store_im_outbound(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<LocalImOutboundReq>,
) -> impl IntoResponse {
    let Some((binding, secret)) = state.local_store.get_im_binding_with_secret(&id) else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "im binding not found" })),
        );
    };
    let defaults = state.local_store.get_im_defaults();
    let chunks = if defaults.auto_chunk {
        chunk_im_message(&req.text, max_chars_for_platform(&binding.platform))
    } else {
        vec![req.text.clone()]
    };
    let sender = req
        .sender_id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "mateone".to_string());
    let mut stored = Vec::with_capacity(chunks.len());
    for chunk in chunks {
        let delivery = deliver_im_outbound(
            &state.http,
            &binding.platform,
            &binding.external_channel_id,
            secret.as_deref(),
            &chunk,
        )
        .await;
        match state.local_store.append_im_message(
            &binding.id,
            "outbound",
            delivery.external_message_id,
            sender.clone(),
            chunk,
            delivery.status,
            None,
        ) {
            Ok(Some(msg)) => stored.push(msg),
            Ok(None) => {
                return (
                    StatusCode::NOT_FOUND,
                    Json(serde_json::json!({ "error": "im binding not found" })),
                );
            }
            Err(e) => return store_err(e),
        }
    }
    (StatusCode::OK, Json(serde_json::to_value(stored).unwrap()))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocalImInboundReq {
    #[serde(default)]
    sender_id: Option<String>,
    #[serde(default)]
    external_message_id: Option<String>,
    #[serde(default)]
    text: Option<String>,
    #[serde(default)]
    content_text: Option<String>,
    #[serde(default)]
    sync_cursor: Option<String>,
}

async fn local_store_im_inbound(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<LocalImInboundReq>,
) -> impl IntoResponse {
    let text = req
        .text
        .or(req.content_text)
        .unwrap_or_default()
        .trim()
        .to_string();
    if text.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Inbound text must not be empty" })),
        );
    }
    let sender = req
        .sender_id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "im-user".to_string());
    let ext_id = req
        .external_message_id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("in_{}", &uuid::Uuid::new_v4().simple().to_string()[..12]));
    match state.local_store.append_im_message(
        &id,
        "inbound",
        ext_id,
        sender,
        text,
        "received".to_string(),
        req.sync_cursor,
    ) {
        Ok(Some(msg)) => (StatusCode::OK, Json(serde_json::to_value(msg).unwrap())),
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "im binding not found" })),
        ),
        Err(e) => store_err(e),
    }
}

async fn local_store_im_messages(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    Json(state.local_store.list_im_messages(&id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn health_endpoint_reports_ok_and_non_empty_cwd() {
        let dir = std::env::temp_dir().join(format!(
            "mateone-health-test-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let store = Arc::new(LocalWorkspaceStore::open_at(dir.join("store.db")));
        let state = RuntimeAppState::with_local_store(store);
        let resp = health(State(state)).await.into_response();
        assert_eq!(resp.status(), StatusCode::OK);
        let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX)
            .await
            .unwrap();
        let body: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(body["status"], "ok");
        assert!(!body["cwd"].as_str().unwrap_or("").trim().is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
