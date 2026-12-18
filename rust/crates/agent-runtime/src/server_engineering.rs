use std::path::PathBuf;

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::json;

use crate::cli_updater::{check_local_cli_updates, execute_local_cli_update};
use crate::diagnostics::collect_diagnostic_bundle;
use crate::handoff::{build_cross_harness_handoff_with_options, HandoffDepth};
use crate::harness::HarnessKind;
use crate::permission_gate::{PermissionDecision, PermissionResolution};
use crate::port_scanner::{kill_listening_port, scan_listening_ports};
use crate::process_monitor::collect_runtime_resources;
use crate::quick_commands::discover_workspace_quick_commands;
use crate::server::RuntimeAppState;
use crate::workspace_cleanup::{execute_workspace_cleanup, scan_workspace_cleanup};
use crate::worktree::{cleanup_worktree_safe, create_isolated_session_worktree};

#[derive(Debug, Deserialize)]
pub struct PendingPermissionsQuery {
    #[serde(default)]
    pub turn_id: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ResolvePermissionBody {
    pub decision: PermissionDecision,
    #[serde(default)]
    pub option_id: Option<String>,
    #[serde(default)]
    pub scope: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct RevertChangeSetBody {
    pub repo_dir: String,
    #[serde(default)]
    pub path: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct IsolateWorktreeBody {
    pub repo_dir: String,
    #[serde(default)]
    pub slug: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CleanupWorktreeBody {
    #[serde(alias = "repo_dir")]
    repo_dir: String,
    #[serde(alias = "worktree_path")]
    worktree_path: String,
    #[serde(default)]
    force: bool,
}

#[derive(Debug, Deserialize)]
struct WorkspaceRootQuery {
    #[serde(default)]
    root: Option<String>,
}

#[derive(Debug, Deserialize)]
struct KillPortBody {
    pid: u32,
    port: u16,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceCleanupExecuteBody {
    root: String,
    ids: Vec<String>,
    #[serde(default)]
    allow_dirty: bool,
}

#[derive(Debug, Deserialize)]
struct SessionSearchQuery {
    #[serde(default)]
    q: String,
    #[serde(default)]
    limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocalHandoffBriefBody {
    #[serde(default = "default_target_harness")]
    target_harness: String,
    #[serde(default)]
    depth: Option<String>,
    #[serde(default)]
    reason: Option<String>,
    #[serde(default)]
    working_dir: Option<String>,
}

fn default_target_harness() -> String {
    "codex".to_string()
}

pub fn engineering_router() -> Router<RuntimeAppState> {
    Router::new()
        .route("/v1/cli/permissions/pending", get(list_pending_permissions))
        .route(
            "/v1/cli/permissions/{request_id}/resolve",
            post(resolve_cli_permission),
        )
        .route(
            "/v1/sessions/{id}/change-sets/summary",
            get(get_change_sets_summary),
        )
        .route(
            "/v1/sessions/{id}/change-sets/{turn_id}/revert",
            post(revert_turn_change_set),
        )
        .route(
            "/v1/sessions/{id}/change-sets/{turn_id}/reapply",
            post(reapply_turn_change_set),
        )
        .route("/v1/git/worktrees/isolate", post(isolate_session_worktree))
        .route("/v1/git/worktrees/cleanup", post(cleanup_session_worktree))
        .route("/v1/runtime/resources", get(get_runtime_resources))
        .route("/v1/runtime/pools/evict", post(evict_runtime_pools))
        .route("/v1/runtime/diagnostics/bundle", get(get_diagnostic_bundle_route))
        .route("/v1/harnesses/local-cli/check-updates", post(check_cli_updates))
        .route("/v1/harnesses/local-cli/{kind}/update", post(update_cli_peer))
        .route("/v1/workspace/ports", get(list_workspace_ports))
        .route("/v1/workspace/ports/kill", post(kill_workspace_port))
        .route("/v1/workspace/quick-commands", get(list_workspace_quick_commands))
        .route("/v1/workspace/cleanup/scan", get(scan_workspace_cleanup_route))
        .route(
            "/v1/workspace/cleanup/execute",
            post(execute_workspace_cleanup_route),
        )
        .route("/v1/local/sessions/search", get(search_local_sessions_route))
        .route(
            "/v1/local-store/sessions/search",
            get(search_local_sessions_route),
        )
        .route(
            "/v1/local/sessions/{id}/handoff-brief",
            post(build_local_handoff_brief_route),
        )
        .route(
            "/v1/local-store/sessions/{id}/handoff-brief",
            post(build_local_handoff_brief_route),
        )
}

async fn list_pending_permissions(
    State(state): State<RuntimeAppState>,
    Query(q): Query<PendingPermissionsQuery>,
) -> impl IntoResponse {
    let tid = q.turn_id.as_deref().map(str::trim).filter(|s| !s.is_empty());
    Json(state.active_cli_turns.permission_gate.list_pending(tid))
}

async fn resolve_cli_permission(
    State(state): State<RuntimeAppState>,
    Path(request_id): Path<String>,
    Json(body): Json<ResolvePermissionBody>,
) -> impl IntoResponse {
    let resolution = PermissionResolution {
        decision: body.decision,
        option_id: body.option_id.clone(),
    };
    match state.active_cli_turns.permission_gate.resolve(
        &request_id,
        body.scope.as_deref(),
        resolution,
    ) {
        Ok(req) => (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "request_id": req.request_id,
                "turn_id": req.turn_id,
                "decision": body.decision.as_str(),
            })),
        ),
        Err(msg) => (
            StatusCode::NOT_FOUND,
            Json(json!({
                "ok": false,
                "error": msg,
            })),
        ),
    }
}

async fn get_change_sets_summary(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let change_sets = state.change_sets.list_session_change_sets(&id);
    let aggregate = state.change_sets.aggregate_session_diff(&id);
    Json(json!({
        "session_id": id,
        "aggregate": aggregate,
        "change_sets": change_sets,
    }))
}

async fn revert_turn_change_set(
    State(state): State<RuntimeAppState>,
    Path((id, turn_id)): Path<(String, String)>,
    Json(body): Json<RevertChangeSetBody>,
) -> impl IntoResponse {
    let repo_dir = PathBuf::from(body.repo_dir.trim());
    let path_filter = body.path.clone();
    let tracker = state.change_sets.clone();
    let res = tokio::task::spawn_blocking(move || {
        tracker.revert_turn_change_set(&repo_dir, &id, &turn_id, path_filter.as_deref())
    })
    .await;

    match res {
        Ok(Ok(rev)) => (StatusCode::OK, Json(serde_json::to_value(rev).unwrap())),
        Ok(Err(msg)) => (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        ),
    }
}

async fn reapply_turn_change_set(
    State(state): State<RuntimeAppState>,
    Path((id, turn_id)): Path<(String, String)>,
    Json(body): Json<RevertChangeSetBody>,
) -> impl IntoResponse {
    let repo_dir = PathBuf::from(body.repo_dir.trim());
    let path_filter = body.path.clone();
    let tracker = state.change_sets.clone();
    let res = tokio::task::spawn_blocking(move || {
        tracker.reapply_turn_change_set(&repo_dir, &id, &turn_id, path_filter.as_deref())
    })
    .await;

    match res {
        Ok(Ok(reapplied)) => (StatusCode::OK, Json(serde_json::to_value(reapplied).unwrap())),
        Ok(Err(msg)) => (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        ),
    }
}

async fn isolate_session_worktree(Json(body): Json<IsolateWorktreeBody>) -> impl IntoResponse {
    let repo_dir = PathBuf::from(body.repo_dir.trim());
    let slug = body.slug.clone();
    let res = tokio::task::spawn_blocking(move || create_isolated_session_worktree(&repo_dir, &slug))
        .await;
    match res {
        Ok(Ok(wt)) => (StatusCode::CREATED, Json(serde_json::to_value(wt).unwrap())),
        Ok(Err(err)) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": err.to_string() })),
        ),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        ),
    }
}

async fn cleanup_session_worktree(Json(body): Json<CleanupWorktreeBody>) -> impl IntoResponse {
    let repo_dir = PathBuf::from(body.repo_dir.trim());
    let wt_path = PathBuf::from(body.worktree_path.trim());
    let force = body.force;
    let res = tokio::task::spawn_blocking(move || cleanup_worktree_safe(&repo_dir, &wt_path, force))
        .await;
    match res {
        Ok(Ok(out)) => (StatusCode::OK, Json(serde_json::to_value(out).unwrap())),
        Ok(Err(err)) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": err.to_string() })),
        ),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        ),
    }
}

async fn get_runtime_resources(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    let active_turns = state.active_cli_turns.clone();
    let snap = tokio::task::spawn_blocking(move || collect_runtime_resources(&active_turns))
        .await
        .unwrap_or_else(|_| collect_runtime_resources(&state.active_cli_turns));
    Json(snap)
}

async fn evict_runtime_pools(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    let acp = state.active_cli_turns.acp_pool.shutdown_all().await;
    let codex = state.active_cli_turns.codex_pool.shutdown_all().await;
    Json(json!({
        "evicted": acp + codex,
    }))
}

async fn get_diagnostic_bundle_route(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    let bundle = collect_diagnostic_bundle(&state).await;
    Json(bundle)
}

async fn check_cli_updates(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    let items = check_local_cli_updates(&state.http).await;
    Json(items)
}

async fn update_cli_peer(Path(kind): Path<String>) -> impl IntoResponse {
    match execute_local_cli_update(&kind).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())).into_response(),
        Err((status, msg)) => (status, Json(json!({ "error": msg }))).into_response(),
    }
}

async fn list_workspace_ports(Query(q): Query<WorkspaceRootQuery>) -> impl IntoResponse {
    let root_opt = q
        .root
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    let res = tokio::task::spawn_blocking(move || scan_listening_ports(root_opt.as_deref()))
        .await
        .unwrap_or_else(|_| scan_listening_ports(None));
    Json(res)
}

async fn kill_workspace_port(Json(body): Json<KillPortBody>) -> impl IntoResponse {
    let pid = body.pid;
    let port = body.port;
    let res = tokio::task::spawn_blocking(move || kill_listening_port(pid, port)).await;
    match res {
        Ok(Ok(out)) => (StatusCode::OK, Json(serde_json::to_value(out).unwrap())).into_response(),
        Ok(Err(msg)) => (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

async fn list_workspace_quick_commands(Query(q): Query<WorkspaceRootQuery>) -> impl IntoResponse {
    let root = q
        .root
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
    let res = tokio::task::spawn_blocking(move || discover_workspace_quick_commands(&root))
        .await
        .unwrap_or_else(|_| crate::quick_commands::QuickCommandsDiscoveryResult {
            root: String::new(),
            commands: Vec::new(),
        });
    Json(res)
}

async fn scan_workspace_cleanup_route(Query(q): Query<WorkspaceRootQuery>) -> impl IntoResponse {
    let root = q
        .root
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
    let res = tokio::task::spawn_blocking(move || scan_workspace_cleanup(&root)).await;
    match res {
        Ok(Ok(scan)) => (StatusCode::OK, Json(serde_json::to_value(scan).unwrap())).into_response(),
        Ok(Err(msg)) => (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

async fn execute_workspace_cleanup_route(
    Json(body): Json<WorkspaceCleanupExecuteBody>,
) -> impl IntoResponse {
    let root = PathBuf::from(body.root.trim());
    let ids = body.ids;
    let allow_dirty = body.allow_dirty;
    let res =
        tokio::task::spawn_blocking(move || execute_workspace_cleanup(&root, &ids, allow_dirty))
            .await;
    match res {
        Ok(Ok(out)) => (StatusCode::OK, Json(serde_json::to_value(out).unwrap())).into_response(),
        Ok(Err(msg)) => (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

async fn search_local_sessions_route(
    State(state): State<RuntimeAppState>,
    Query(q): Query<SessionSearchQuery>,
) -> impl IntoResponse {
    let limit = q.limit.unwrap_or(20).clamp(1, 50);
    let hits = state.local_store.search_sessions(&q.q, limit);
    Json(json!({
        "query": q.q.trim(),
        "hits": hits,
    }))
}

async fn build_local_handoff_brief_route(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(body): Json<LocalHandoffBriefBody>,
) -> impl IntoResponse {
    let Some(detail) = state.local_store.get_session_detail(&id) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": format!("Session not found: {id}") })),
        )
            .into_response();
    };
    let from = HarnessKind::from_str_lossy(&detail.session.session.harness_kind)
        .unwrap_or(HarnessKind::ClaudeCode);
    let to = HarnessKind::from_str_lossy(&body.target_harness).unwrap_or(HarnessKind::Codex);
    let entries: Vec<crate::registry::TranscriptEntry> = detail
        .messages
        .iter()
        .map(|m| crate::registry::TranscriptEntry {
            id: m.id.clone(),
            role: m.role.clone(),
            harness: m
                .harness_kind
                .as_deref()
                .and_then(HarnessKind::from_str_lossy)
                .unwrap_or(from),
            content: m.content_text.clone(),
            created_at_ms: m.created_at,
        })
        .collect();
    let depth = HandoffDepth::from_str_lossy(body.depth.as_deref());
    let working_dir = body
        .working_dir
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .or(Some(detail.session.session.working_dir.as_str()));
    let reason = body.reason.as_deref().unwrap_or("continue_in_new_session");
    let pkg = build_cross_harness_handoff_with_options(
        &id,
        from,
        to,
        reason,
        &entries,
        12_000,
        depth,
        working_dir,
    );
    (StatusCode::OK, Json(serde_json::to_value(pkg).unwrap())).into_response()
}
