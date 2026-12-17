use std::path::PathBuf;

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::orca::{OrcaMessageKind, OrcaOrchestrator, OrcaTeam, OrcaWorker, WorkerStatus};
use crate::server::RuntimeAppState;
use crate::worktree::{merge_worktree_into_main, GitError};

pub fn orca_routes() -> Router<RuntimeAppState> {
    Router::new()
        .route("/v1/orca/teams", get(list_orca_teams).post(create_orca_team))
        .route("/v1/orca/teams/{id}", get(get_orca_team).delete(delete_orca_team))
        .route("/v1/orca/teams/{id}/workers", post(spawn_orca_worker))
        .route(
            "/v1/orca/teams/{id}/workers/{wid}",
            axum::routing::patch(update_orca_worker).delete(remove_orca_worker),
        )
        .route(
            "/v1/orca/teams/{id}/workers/{wid}/dispatch",
            post(dispatch_orca_worker),
        )
        .route(
            "/v1/orca/teams/{id}/workers/{wid}/report",
            post(submit_orca_report),
        )
        .route("/v1/orca/teams/{id}/workers/{wid}/ack", post(ack_orca_attention))
        .route("/v1/orca/teams/{id}/messages", post(post_orca_message))
        .route(
            "/v1/orca/teams/{id}/gates/{mid}/resolve",
            post(resolve_orca_gate),
        )
        .route("/v1/orca/teams/{id}/synthesis", post(record_orca_synthesis))
        .route(
            "/v1/orca/saved-teams",
            get(list_saved_teams).post(save_team_preset),
        )
        .route("/v1/orca/saved-teams/{id}", delete(delete_saved_team))
        .route("/v1/orca/worktree/merge", post(merge_orca_worktree))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateOrcaTeamRequest {
    #[serde(default)]
    pub session_id: String,
    pub title: String,
    #[serde(default = "default_lead_harness")]
    pub lead_harness: String,
}

fn default_lead_harness() -> String {
    "claude-code".to_string()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpawnOrcaWorkerRequest {
    pub name: String,
    pub role: String,
    #[serde(alias = "harnessKind", default = "default_worker_harness")]
    pub harness: String,
    #[serde(default)]
    pub model_id: Option<String>,
    #[serde(default)]
    pub worktree_path: Option<String>,
    #[serde(default)]
    pub host_device_id: Option<String>,
    #[serde(default)]
    pub permission_mode: Option<String>,
    #[serde(default)]
    pub companion_id: Option<String>,
}

fn default_worker_harness() -> String {
    "codex".to_string()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateOrcaWorkerRequest {
    #[serde(default)]
    pub worktree_path: Option<String>,
    #[serde(default)]
    pub worktree_branch: Option<String>,
    #[serde(default)]
    pub host_device_id: Option<String>,
    #[serde(default)]
    pub permission_mode: Option<String>,
    #[serde(default)]
    pub status: Option<WorkerStatus>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DispatchOrcaWorkerRequest {
    pub task: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrcaReportRequest {
    #[serde(alias = "reportText", default)]
    pub summary: String,
    #[serde(default)]
    pub status: WorkerStatus,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PostOrcaMessageRequest {
    #[serde(default)]
    pub worker_id: Option<String>,
    #[serde(default = "default_sender")]
    pub sender_name: String,
    #[serde(default)]
    pub kind: OrcaMessageKind,
    pub content: String,
}

fn default_sender() -> String {
    "Coordinator".to_string()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveOrcaGateRequest {
    pub approved: bool,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordSynthesisRequest {
    pub summary: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveTeamPresetRequest {
    pub name: String,
    pub topology_json: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeOrcaWorktreeRequest {
    pub repo_dir: String,
    pub worktree_path: String,
    #[serde(default)]
    pub commit_message: Option<String>,
    #[serde(default = "default_true")]
    pub cleanup: bool,
}

fn default_true() -> bool {
    true
}

fn worker_to_view_json(w: &OrcaWorker) -> Value {
    json!({
        "id": w.id,
        "teamId": w.team_id,
        "name": w.name,
        "role": w.role,
        "harnessKind": w.harness,
        "modelId": w.model_id,
        "worktreePath": if w.worktree_path.is_empty() { Value::Null } else { Value::String(w.worktree_path.clone()) },
        "worktreeBranch": w.worktree_branch,
        "hostDeviceId": w.host_device_id,
        "permissionMode": w.permission_mode,
        "companionId": w.companion_id,
        "status": w.status,
        "assignedTask": w.assigned_task,
        "lastReportText": w.last_report_text,
        "lastReportAt": w.last_report_at_ms,
        "attentionAckAt": w.attention_ack_at_ms,
        "needsAttention": OrcaOrchestrator::needs_attention(w),
        "createdAt": w.created_at_ms,
        "updatedAt": w.updated_at_ms,
    })
}

fn team_to_summary_json(t: &OrcaTeam) -> Value {
    json!({
        "id": t.id,
        "sessionId": t.session_id,
        "accountId": "local",
        "title": t.title,
        "leadHarness": t.lead_harness,
        "status": t.status,
        "workerCount": t.workers.len(),
        "lastSynthesis": t.last_synthesis,
        "lastSynthesisAtMs": t.last_synthesis_at_ms,
        "createdAt": t.created_at_ms,
        "updatedAt": t.updated_at_ms,
    })
}

fn team_to_detail_json(t: &OrcaTeam) -> Value {
    let workers: Vec<Value> = t.workers.iter().map(worker_to_view_json).collect();
    json!({
        "team": team_to_summary_json(t),
        "workers": workers,
        "messages": t.messages,
        "lastSynthesis": t.last_synthesis,
        "lastSynthesisAtMs": t.last_synthesis_at_ms,
    })
}

async fn list_orca_teams(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    let list: Vec<Value> = state
        .orca
        .list_teams()
        .iter()
        .map(team_to_summary_json)
        .collect();
    Json(list)
}

async fn create_orca_team(
    State(state): State<RuntimeAppState>,
    Json(req): Json<CreateOrcaTeamRequest>,
) -> impl IntoResponse {
    let team = state
        .orca
        .create_team(&req.session_id, &req.title, &req.lead_harness);
    (StatusCode::CREATED, Json(team_to_summary_json(&team)))
}

async fn get_orca_team(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.orca.get_team(&id) {
        Some(t) => (StatusCode::OK, Json(team_to_detail_json(&t))),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "team_not_found" }))),
    }
}

async fn delete_orca_team(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if state.orca.delete_team(&id) {
        (StatusCode::OK, Json(json!({ "deleted": true })))
    } else {
        (StatusCode::NOT_FOUND, Json(json!({ "error": "team_not_found" })))
    }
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
        &req.harness,
        req.model_id,
        req.worktree_path,
        req.host_device_id,
        req.permission_mode,
        req.companion_id,
    ) {
        Some(w) => (StatusCode::CREATED, Json(worker_to_view_json(&w))),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "team_not_found" }))),
    }
}

async fn update_orca_worker(
    State(state): State<RuntimeAppState>,
    Path((id, wid)): Path<(String, String)>,
    Json(req): Json<UpdateOrcaWorkerRequest>,
) -> impl IntoResponse {
    match state.orca.update_worker(
        &id,
        &wid,
        req.worktree_path,
        req.worktree_branch,
        req.host_device_id,
        req.permission_mode,
        req.status,
    ) {
        Some(w) => (StatusCode::OK, Json(worker_to_view_json(&w))),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "worker_not_found" }))),
    }
}

async fn remove_orca_worker(
    State(state): State<RuntimeAppState>,
    Path((id, wid)): Path<(String, String)>,
) -> impl IntoResponse {
    if state.orca.remove_worker(&id, &wid) {
        (StatusCode::OK, Json(json!({ "removed": true })))
    } else {
        (StatusCode::NOT_FOUND, Json(json!({ "error": "worker_not_found" })))
    }
}

async fn dispatch_orca_worker(
    State(state): State<RuntimeAppState>,
    Path((id, wid)): Path<(String, String)>,
    Json(req): Json<DispatchOrcaWorkerRequest>,
) -> impl IntoResponse {
    match state.orca.dispatch_task(&id, &wid, &req.task) {
        Some(w) => (StatusCode::OK, Json(worker_to_view_json(&w))),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "worker_not_found" }))),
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
            Json(json!({
                "worker": worker_to_view_json(&w),
                "report": r,
                "needsAttention": OrcaOrchestrator::needs_attention(&w),
            })),
        ),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "worker_not_found" }))),
    }
}

async fn ack_orca_attention(
    State(state): State<RuntimeAppState>,
    Path((id, wid)): Path<(String, String)>,
) -> impl IntoResponse {
    match state.orca.acknowledge_attention(&id, &wid, None) {
        Some(w) => (
            StatusCode::OK,
            Json(json!({
                "worker": worker_to_view_json(&w),
                "needsAttention": OrcaOrchestrator::needs_attention(&w),
            })),
        ),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "worker_not_found" }))),
    }
}

async fn post_orca_message(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<PostOrcaMessageRequest>,
) -> impl IntoResponse {
    match state
        .orca
        .post_message(&id, req.worker_id, &req.sender_name, req.kind, &req.content)
    {
        Some(m) => (StatusCode::CREATED, Json(serde_json::to_value(m).unwrap())),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "team_not_found" }))),
    }
}

async fn resolve_orca_gate(
    State(state): State<RuntimeAppState>,
    Path((id, mid)): Path<(String, String)>,
    Json(req): Json<ResolveOrcaGateRequest>,
) -> impl IntoResponse {
    match state
        .orca
        .resolve_gate(&id, &mid, req.approved, req.note.as_deref())
    {
        Some(m) => (StatusCode::OK, Json(serde_json::to_value(m).unwrap())),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "gate_not_found" }))),
    }
}

async fn record_orca_synthesis(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<RecordSynthesisRequest>,
) -> impl IntoResponse {
    match state.orca.record_synthesis(&id, &req.summary) {
        Some(t) => (StatusCode::OK, Json(team_to_detail_json(&t))),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "team_not_found" }))),
    }
}

async fn list_saved_teams(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    let items: Vec<Value> = state
        .orca
        .list_saved_teams()
        .into_iter()
        .map(|p| {
            json!({
                "id": p.id,
                "accountId": "local",
                "name": p.name,
                "topologyJson": p.topology_json,
                "createdAt": p.created_at_ms,
            })
        })
        .collect();
    Json(items)
}

async fn save_team_preset(
    State(state): State<RuntimeAppState>,
    Json(req): Json<SaveTeamPresetRequest>,
) -> impl IntoResponse {
    let p = state.orca.save_team_preset(&req.name, &req.topology_json);
    (
        StatusCode::CREATED,
        Json(json!({
            "id": p.id,
            "accountId": "local",
            "name": p.name,
            "topologyJson": p.topology_json,
            "createdAt": p.created_at_ms,
        })),
    )
}

async fn delete_saved_team(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if state.orca.delete_saved_team(&id) {
        (StatusCode::OK, Json(json!({ "deleted": true })))
    } else {
        (StatusCode::NOT_FOUND, Json(json!({ "error": "preset_not_found" })))
    }
}

async fn merge_orca_worktree(Json(req): Json<MergeOrcaWorktreeRequest>) -> impl IntoResponse {
    match merge_worktree_into_main(
        &PathBuf::from(&req.repo_dir),
        &PathBuf::from(&req.worktree_path),
        req.commit_message.as_deref(),
        req.cleanup,
    ) {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(err) => {
            let status = match err {
                GitError::InvalidInput(_) => StatusCode::BAD_REQUEST,
                GitError::CommandFailed(_) => StatusCode::UNPROCESSABLE_ENTITY,
                GitError::TimedOut(_) => StatusCode::GATEWAY_TIMEOUT,
                GitError::Io(_) => StatusCode::INTERNAL_SERVER_ERROR,
            };
            (status, Json(json!({ "error": err.to_string() })))
        }
    }
}
