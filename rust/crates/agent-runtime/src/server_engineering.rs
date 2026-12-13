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

use crate::permission_gate::{PermissionDecision, PermissionResolution};
use crate::process_monitor::collect_runtime_resources;
use crate::server::RuntimeAppState;
use crate::worktree::create_isolated_session_worktree;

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
        .route("/v1/git/worktrees/isolate", post(isolate_session_worktree))
        .route("/v1/runtime/resources", get(get_runtime_resources))
        .route("/v1/runtime/pools/evict", post(evict_runtime_pools))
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
