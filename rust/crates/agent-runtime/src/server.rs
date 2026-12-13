use std::path::PathBuf;
use std::sync::Arc;

use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderValue, StatusCode},
    response::{
        sse::{KeepAlive, Sse},
        IntoResponse,
    },
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use tower_http::cors::CorsLayer;

use crate::audit_trace::AuditTraceStore;
use crate::change_set::{ChangeSetTracker, TurnChangeSet};
use crate::cli_adapter::{
    inspect_local_cli_harnesses, spawn_cli_turn_stream, ActiveCliTurns, CliTurnStreamRequest,
};
use crate::exec::{run_workspace_command, ShellExecRequest};
use crate::file_browser::{
    fuzzy_find_files, list_workspace_tree, read_workspace_file, search_workspace_content,
    FileBrowserError,
};
use crate::harness::{HarnessKind, TurnRequest};
use crate::orca::{OrcaOrchestrator, WorkerStatus};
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
    pub orca: Arc<OrcaOrchestrator>,
    pub project_context: Arc<ProjectContextStore>,
    pub change_sets: Arc<ChangeSetTracker>,
    pub policy: Arc<mateone_collections::RwLock<SandboxPolicyEngine>>,
    pub audit_traces: Arc<AuditTraceStore>,
    pub active_cli_turns: Arc<ActiveCliTurns>,
}

impl RuntimeAppState {
    pub fn new() -> Self {
        Self {
            registry: Arc::new(SessionRegistry::new()),
            orca: Arc::new(OrcaOrchestrator::new()),
            project_context: Arc::new(ProjectContextStore::new()),
            change_sets: Arc::new(ChangeSetTracker::new()),
            policy: Arc::new(mateone_collections::RwLock::new(SandboxPolicyEngine::default())),
            audit_traces: Arc::new(AuditTraceStore::new()),
            active_cli_turns: Arc::new(ActiveCliTurns::new()),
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
pub struct CreateOrcaTeamRequest {
    pub session_id: String,
    pub title: String,
    pub lead_harness: HarnessKind,
}

#[derive(Debug, Deserialize)]
pub struct SpawnOrcaWorkerRequest {
    pub name: String,
    pub role: String,
    pub harness: HarnessKind,
    #[serde(default)]
    pub model_id: Option<String>,
    #[serde(default)]
    pub worktree_path: Option<String>,
    #[serde(default)]
    pub host_device_id: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct OrcaReportRequest {
    pub summary: String,
    pub status: WorkerStatus,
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
}

pub fn build_router(state: RuntimeAppState) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/metrics", get(prometheus_metrics))
        .route("/v1/harnesses", get(list_harnesses))
        .route("/v1/harnesses/local-cli", get(list_local_cli_harnesses))
        .route("/v1/cli/turns/stream", post(stream_local_cli_turn))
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
        .route("/v1/workspace/exec", post(workspace_exec))
        .route("/v1/git/context", post(git_context))
        .route("/v1/git/diff", post(git_diff))
        .route("/v1/git/snapshot", post(git_snapshot))
        .route("/v1/git/worktrees", post(git_worktrees))
        .route("/v1/git/worktrees/create", post(git_worktree_create))
        .route("/v1/git/worktrees/remove", post(git_worktree_remove))
        .route("/v1/orca/teams", get(list_orca_teams).post(create_orca_team))
        .route("/v1/orca/teams/{id}/workers", post(spawn_orca_worker))
        .route("/v1/orca/teams/{id}/workers/{wid}/report", post(submit_orca_report))
        .route("/v1/orca/teams/{id}/workers/{wid}/ack", post(ack_orca_attention))
        .route("/v1/project-context/notes", get(list_context_notes).post(upsert_context_note))
        .route("/v1/project-context/sync-commit", post(sync_context_commit))
        .route("/v1/project-context/search", get(search_context_notes))
        .route("/v1/policy", get(get_policy).post(update_policy))
        .route("/v1/policy/evaluate", post(evaluate_policy))
        .layer(CorsLayer::permissive())
        .with_state(state)
}

async fn health(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    let (acp, codex, in_flight) = state.active_cli_turns.pool_telemetry();
    Json(HealthResponse {
        status: "ok",
        service: "mateone-agent-runtime",
        active_sessions: state.registry.list_sessions().len(),
        harnesses: state.registry.router().descriptors().len(),
        in_flight_cli_turns: in_flight,
        acp_pool_idle: acp.idle_processes,
        codex_pool_idle: codex.idle_processes,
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

async fn list_local_cli_harnesses() -> impl IntoResponse {
    Json(inspect_local_cli_harnesses().await)
}

async fn stream_local_cli_turn(
    State(state): State<RuntimeAppState>,
    Json(req): Json<CliTurnStreamRequest>,
) -> impl IntoResponse {
    let mut resp = Sse::new(spawn_cli_turn_stream(req, state.active_cli_turns.clone()))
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

async fn workspace_exec(Json(req): Json<ShellExecRequest>) -> impl IntoResponse {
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

async fn files_read(Json(req): Json<FileReadRequest>) -> impl IntoResponse {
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

fn map_git_error(err: GitError) -> (StatusCode, Json<serde_json::Value>) {
    let status = match err {
        GitError::InvalidInput(_) => StatusCode::BAD_REQUEST,
        GitError::CommandFailed(_) => StatusCode::UNPROCESSABLE_ENTITY,
        GitError::Io(_) => StatusCode::INTERNAL_SERVER_ERROR,
    };
    (status, Json(serde_json::json!({ "error": err.to_string() })))
}

async fn git_context(Json(req): Json<GitRepoRequest>) -> impl IntoResponse {
    match inspect_git_context(&PathBuf::from(&req.repo_dir)) {
        Ok(ctx) => (StatusCode::OK, Json(serde_json::to_value(ctx).unwrap())),
        Err(err) => map_git_error(err),
    }
}

async fn git_diff(Json(req): Json<GitRepoRequest>) -> impl IntoResponse {
    match git_diff_text(&PathBuf::from(&req.repo_dir), req.staged) {
        Ok(diff) => (StatusCode::OK, Json(serde_json::json!({ "diff": diff }))),
        Err(err) => map_git_error(err),
    }
}

async fn git_snapshot(Json(req): Json<GitRepoRequest>) -> impl IntoResponse {
    match capture_snapshot(&PathBuf::from(&req.repo_dir)) {
        Ok(snap) => (StatusCode::OK, Json(serde_json::to_value(snap).unwrap())),
        Err(err) => map_git_error(err),
    }
}

async fn git_worktrees(Json(req): Json<GitRepoRequest>) -> impl IntoResponse {
    match list_worktrees(&PathBuf::from(&req.repo_dir)) {
        Ok(list) => (StatusCode::OK, Json(serde_json::to_value(list).unwrap())),
        Err(err) => map_git_error(err),
    }
}

async fn git_worktree_create(Json(req): Json<WorktreeCreateRequest>) -> impl IntoResponse {
    match create_worktree(
        &PathBuf::from(&req.repo_dir),
        &PathBuf::from(&req.worktree_path),
        &req.branch_name,
    ) {
        Ok(wt) => (StatusCode::CREATED, Json(serde_json::to_value(wt).unwrap())),
        Err(err) => map_git_error(err),
    }
}

async fn git_worktree_remove(Json(req): Json<WorktreeRemoveRequest>) -> impl IntoResponse {
    match remove_worktree(
        &PathBuf::from(&req.repo_dir),
        &PathBuf::from(&req.worktree_path),
        req.force,
    ) {
        Ok(()) => (StatusCode::OK, Json(serde_json::json!({ "removed": true }))),
        Err(err) => map_git_error(err),
    }
}

async fn list_orca_teams(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.orca.list_teams())
}

async fn create_orca_team(
    State(state): State<RuntimeAppState>,
    Json(req): Json<CreateOrcaTeamRequest>,
) -> impl IntoResponse {
    let team = state.orca.create_team(&req.session_id, &req.title, req.lead_harness);
    (StatusCode::CREATED, Json(team))
}

async fn spawn_orca_worker(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<SpawnOrcaWorkerRequest>,
) -> impl IntoResponse {
    match state.orca.spawn_worker(
        &id,
        &req.name,
        &req.role,
        req.harness,
        req.model_id,
        req.worktree_path,
        req.host_device_id,
    ) {
        Some(w) => (StatusCode::CREATED, Json(serde_json::to_value(w).unwrap())),
        None => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "team_not_found" })),
        ),
    }
}

async fn submit_orca_report(
    State(state): State<RuntimeAppState>,
    Path((id, wid)): Path<(String, String)>,
    Json(req): Json<OrcaReportRequest>,
) -> impl IntoResponse {
    match state.orca.submit_report(&id, &wid, &req.summary, req.status) {
        Some((w, r)) => (
            StatusCode::OK,
            Json(serde_json::json!({ "worker": w, "report": r, "needs_attention": OrcaOrchestrator::needs_attention(&w) })),
        ),
        None => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "worker_not_found" })),
        ),
    }
}

async fn ack_orca_attention(
    State(state): State<RuntimeAppState>,
    Path((id, wid)): Path<(String, String)>,
) -> impl IntoResponse {
    match state.orca.acknowledge_attention(&id, &wid, None) {
        Some(w) => (
            StatusCode::OK,
            Json(serde_json::json!({ "worker": w, "needs_attention": OrcaOrchestrator::needs_attention(&w) })),
        ),
        None => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "worker_not_found" })),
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
    let cs: TurnChangeSet =
        ChangeSetTracker::capture_snapshot(&id, &req.turn_id, &req.before_files, &req.after_files);
    let stored = state.change_sets.record_turn_change_set(cs);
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
