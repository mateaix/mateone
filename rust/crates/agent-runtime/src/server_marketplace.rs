use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{get, patch, post},
    Json, Router,
};
use serde::Deserialize;

use crate::local_store::marketplace::open_source_catalog_json;
use crate::local_store::{
    ToggleEnabledReq, UpsertLocalMcpServerReq, UpsertLocalPluginReq, UpsertLocalSkillReq,
};
use crate::server::RuntimeAppState;

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillSearchQuery {
    #[serde(default)]
    pub q: Option<String>,
}

pub fn marketplace_routes() -> Router<RuntimeAppState> {
    Router::new()
        .route("/v1/local-store/marketplace/catalog", get(get_catalog))
        .route(
            "/v1/local-store/plugins",
            get(list_plugins).post(install_plugin),
        )
        .route(
            "/v1/local-store/plugins/{id}",
            patch(toggle_plugin).delete(uninstall_plugin),
        )
        .route(
            "/v1/local-store/skills",
            get(list_skills).post(publish_skill),
        )
        .route("/v1/local-store/skills/{id}/install", post(install_skill))
        .route(
            "/v1/local-store/skills/{slug}",
            get(get_skill).delete(delete_skill),
        )
        .route(
            "/v1/local-store/mcp/servers",
            get(list_mcp_servers).post(register_mcp_server),
        )
        .route(
            "/v1/local-store/mcp/servers/{id}",
            patch(toggle_mcp_server).delete(delete_mcp_server),
        )
}

fn err_resp(status: StatusCode, msg: impl Into<String>) -> (StatusCode, Json<serde_json::Value>) {
    (status, Json(serde_json::json!({ "error": msg.into() })))
}

async fn get_catalog() -> impl IntoResponse {
    Json(open_source_catalog_json())
}

async fn list_plugins(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.local_store.list_plugins())
}

async fn install_plugin(
    State(state): State<RuntimeAppState>,
    Json(req): Json<UpsertLocalPluginReq>,
) -> impl IntoResponse {
    match state.local_store.install_plugin(req) {
        Ok(p) => (StatusCode::CREATED, Json(serde_json::to_value(p).unwrap())),
        Err(e) => err_resp(StatusCode::BAD_REQUEST, e),
    }
}

async fn toggle_plugin(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<ToggleEnabledReq>,
) -> impl IntoResponse {
    match state.local_store.toggle_plugin(&id, req.enabled) {
        Ok(Some(p)) => (StatusCode::OK, Json(serde_json::to_value(p).unwrap())),
        Ok(None) => err_resp(StatusCode::NOT_FOUND, "plugin_not_found"),
        Err(e) => err_resp(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn uninstall_plugin(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.local_store.uninstall_plugin(&id) {
        Ok(deleted) => (StatusCode::OK, Json(serde_json::json!({ "deleted": deleted }))),
        Err(e) => err_resp(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn list_skills(
    State(state): State<RuntimeAppState>,
    Query(q): Query<SkillSearchQuery>,
) -> impl IntoResponse {
    Json(state.local_store.list_skills(q.q.as_deref()))
}

async fn get_skill(
    State(state): State<RuntimeAppState>,
    Path(slug): Path<String>,
) -> impl IntoResponse {
    match state.local_store.get_skill_by_slug(&slug) {
        Some(s) => (StatusCode::OK, Json(serde_json::to_value(s).unwrap())),
        None => err_resp(StatusCode::NOT_FOUND, "skill_not_found"),
    }
}

async fn publish_skill(
    State(state): State<RuntimeAppState>,
    Json(req): Json<UpsertLocalSkillReq>,
) -> impl IntoResponse {
    match state.local_store.publish_skill(req) {
        Ok(s) => (StatusCode::CREATED, Json(serde_json::to_value(s).unwrap())),
        Err(e) => err_resp(StatusCode::BAD_REQUEST, e),
    }
}

async fn install_skill(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.local_store.install_skill(&id) {
        Ok(Some(s)) => (StatusCode::OK, Json(serde_json::to_value(s).unwrap())),
        Ok(None) => err_resp(StatusCode::NOT_FOUND, "skill_not_found"),
        Err(e) => err_resp(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn delete_skill(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.local_store.delete_skill(&id) {
        Ok(deleted) => (StatusCode::OK, Json(serde_json::json!({ "deleted": deleted }))),
        Err(e) => err_resp(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn list_mcp_servers(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.local_store.list_mcp_servers())
}

async fn register_mcp_server(
    State(state): State<RuntimeAppState>,
    Json(req): Json<UpsertLocalMcpServerReq>,
) -> impl IntoResponse {
    match state.local_store.register_mcp_server(req) {
        Ok(m) => (StatusCode::CREATED, Json(serde_json::to_value(m).unwrap())),
        Err(e) => err_resp(StatusCode::BAD_REQUEST, e),
    }
}

async fn toggle_mcp_server(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<ToggleEnabledReq>,
) -> impl IntoResponse {
    match state.local_store.toggle_mcp_server(&id, req.enabled) {
        Ok(Some(m)) => (StatusCode::OK, Json(serde_json::to_value(m).unwrap())),
        Ok(None) => err_resp(StatusCode::NOT_FOUND, "mcp_server_not_found"),
        Err(e) => err_resp(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn delete_mcp_server(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.local_store.delete_mcp_server(&id) {
        Ok(deleted) => (StatusCode::OK, Json(serde_json::json!({ "deleted": deleted }))),
        Err(e) => err_resp(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}
