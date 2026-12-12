use std::sync::Arc;

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use tower_http::cors::CorsLayer;

use crate::harness::{HarnessKind, TurnRequest};
use crate::registry::SessionRegistry;
use crate::rope::{compute_diff_hunks, RopeBuffer};
use crate::turn_queue::QueuedTurnItem;

#[derive(Clone)]
pub struct RuntimeAppState {
    pub registry: Arc<SessionRegistry>,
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

#[derive(Debug, Serialize)]
struct HealthResponse {
    status: &'static str,
    service: &'static str,
    active_sessions: usize,
    harnesses: usize,
}

pub fn build_router(state: RuntimeAppState) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/v1/harnesses", get(list_harnesses))
        .route("/v1/sessions", get(list_sessions).post(create_session))
        .route("/v1/sessions/{id}", get(get_session))
        .route("/v1/sessions/{id}/turns", post(execute_turn))
        .route("/v1/sessions/{id}/handoff", post(handoff_session))
        .route("/v1/sessions/{id}/queue", post(enqueue_turn))
        .route("/v1/sessions/{id}/queue/drain", post(drain_queue))
        .route("/v1/sessions/{id}/stop", post(stop_session))
        .route("/v1/diff/compute", post(diff_compute))
        .layer(CorsLayer::permissive())
        .with_state(state)
}

async fn health(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(HealthResponse {
        status: "ok",
        service: "mateone-agent-runtime",
        active_sessions: state.registry.list_sessions().len(),
        harnesses: state.registry.router().descriptors().len(),
    })
}

async fn list_harnesses(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.registry.router().descriptors())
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
