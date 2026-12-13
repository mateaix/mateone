use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{delete, get, post},
    Json, Router,
};
use serde::Deserialize;

use crate::memory_sqlite::{
    CreateMemoryInput, LinkMemoryInput, MemoryOpError, UpdateMemoryInput,
};
use crate::server::RuntimeAppState;

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryListQuery {
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub scope_id: Option<String>,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemorySearchQuery {
    #[serde(default)]
    pub q: String,
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub scope_id: Option<String>,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryScopeQuery {
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub scope_id: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryIndexQuery {
    #[serde(default)]
    pub scope_id: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryEdgesQuery {
    #[serde(default)]
    pub memory_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportMarkdownReq {
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub scope_id: Option<String>,
    pub markdown: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveScopeReq {
    pub path: String,
}

pub fn memory_routes() -> Router<RuntimeAppState> {
    Router::new()
        .route("/v1/memory", get(list_memories).post(create_memory))
        .route("/v1/memory/search", get(search_memories))
        .route("/v1/memory/consolidate", post(consolidate_memories))
        .route("/v1/memory/export", get(export_markdown))
        .route("/v1/memory/import", post(import_markdown))
        .route("/v1/memory/stats", get(memory_stats))
        .route("/v1/memory/scopes", get(memory_scopes))
        .route("/v1/memory/index", get(memory_index_snapshot))
        .route("/v1/memory/edges", get(list_edges).post(create_edge))
        .route("/v1/memory/edges/{id}", delete(delete_edge))
        .route("/v1/memory/resolve-scope", post(resolve_scope))
        .route(
            "/v1/memory/{id}",
            get(get_memory).put(update_memory).delete(delete_memory),
        )
}

fn map_mem_err(err: MemoryOpError) -> (StatusCode, Json<serde_json::Value>) {
    match err {
        MemoryOpError::BadRequest(msg) => {
            (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": msg })))
        }
        MemoryOpError::NotFound(msg) => {
            (StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": msg })))
        }
        MemoryOpError::Conflict(current) => (
            StatusCode::CONFLICT,
            Json(serde_json::json!({
                "error": "conflict",
                "message": "Memory entry was modified elsewhere; review latest version.",
                "current": current,
            })),
        ),
        MemoryOpError::Internal(msg) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": msg })),
        ),
    }
}

async fn list_memories(
    State(state): State<RuntimeAppState>,
    Query(q): Query<MemoryListQuery>,
) -> impl IntoResponse {
    match state.memory_store.list_memories(
        q.scope.as_deref(),
        q.scope_id.as_deref(),
        q.category.as_deref(),
        q.limit,
    ) {
        Ok(list) => (StatusCode::OK, Json(serde_json::to_value(list).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn create_memory(
    State(state): State<RuntimeAppState>,
    Json(req): Json<CreateMemoryInput>,
) -> impl IntoResponse {
    match state.memory_store.create_memory(req) {
        Ok(res) => (StatusCode::CREATED, Json(serde_json::to_value(res).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn get_memory(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.memory_store.get_memory(&id) {
        Ok(Some(entry)) => (StatusCode::OK, Json(serde_json::to_value(entry).unwrap())),
        Ok(None) => map_mem_err(MemoryOpError::NotFound(format!("memory not found: {id}"))),
        Err(e) => map_mem_err(e),
    }
}

async fn update_memory(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<UpdateMemoryInput>,
) -> impl IntoResponse {
    match state.memory_store.update_memory(&id, req) {
        Ok(entry) => (StatusCode::OK, Json(serde_json::to_value(entry).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn delete_memory(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.memory_store.delete_memory(&id) {
        Ok(deleted) => (
            StatusCode::OK,
            Json(serde_json::json!({ "deleted": deleted, "id": id })),
        ),
        Err(e) => map_mem_err(e),
    }
}

async fn search_memories(
    State(state): State<RuntimeAppState>,
    Query(q): Query<MemorySearchQuery>,
) -> impl IntoResponse {
    match state.memory_store.search_memories(
        &q.q,
        q.scope.as_deref(),
        q.scope_id.as_deref(),
        q.limit.unwrap_or(10),
    ) {
        Ok(hits) => (StatusCode::OK, Json(serde_json::to_value(hits).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn consolidate_memories(
    State(state): State<RuntimeAppState>,
    Query(q): Query<MemoryScopeQuery>,
) -> impl IntoResponse {
    match state
        .memory_store
        .consolidate_memories(q.scope.as_deref(), q.scope_id.as_deref())
    {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn export_markdown(
    State(state): State<RuntimeAppState>,
    Query(q): Query<MemoryScopeQuery>,
) -> impl IntoResponse {
    match state.memory_store.export_markdown(q.scope.as_deref()) {
        Ok(md) => (StatusCode::OK, Json(serde_json::to_value(md).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn import_markdown(
    State(state): State<RuntimeAppState>,
    Json(req): Json<ImportMarkdownReq>,
) -> impl IntoResponse {
    match state.memory_store.import_markdown(
        req.scope.as_deref(),
        req.scope_id.as_deref(),
        &req.markdown,
    ) {
        Ok(entries) => (StatusCode::OK, Json(serde_json::to_value(entries).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn memory_stats(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    match state.memory_store.stats() {
        Ok(stats) => (StatusCode::OK, Json(serde_json::to_value(stats).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn memory_scopes(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    match state.memory_store.list_scopes() {
        Ok(scopes) => (StatusCode::OK, Json(serde_json::to_value(scopes).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn memory_index_snapshot(
    State(state): State<RuntimeAppState>,
    Query(q): Query<MemoryIndexQuery>,
) -> impl IntoResponse {
    match state.memory_store.build_index_snapshot(q.scope_id.as_deref()) {
        Ok(snap) => (StatusCode::OK, Json(serde_json::to_value(snap).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn list_edges(
    State(state): State<RuntimeAppState>,
    Query(q): Query<MemoryEdgesQuery>,
) -> impl IntoResponse {
    match state.memory_store.list_edges(q.memory_id.as_deref()) {
        Ok(edges) => (StatusCode::OK, Json(serde_json::to_value(edges).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn create_edge(
    State(state): State<RuntimeAppState>,
    Json(req): Json<LinkMemoryInput>,
) -> impl IntoResponse {
    match state.memory_store.create_edge(req) {
        Ok(edge) => (StatusCode::CREATED, Json(serde_json::to_value(edge).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn delete_edge(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.memory_store.delete_edge(&id) {
        Ok(deleted) => (
            StatusCode::OK,
            Json(serde_json::json!({ "deleted": deleted, "id": id })),
        ),
        Err(e) => map_mem_err(e),
    }
}

async fn resolve_scope(Json(req): Json<ResolveScopeReq>) -> impl IntoResponse {
    let resolved = crate::memory_sqlite::resolve_project_scope(&req.path);
    (StatusCode::OK, Json(serde_json::to_value(resolved).unwrap()))
}
