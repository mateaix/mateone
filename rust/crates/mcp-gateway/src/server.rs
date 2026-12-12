use std::sync::Arc;

use axum::{
    extract::State,
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use mateone_core::protocol::plugin::GhostManifest;
use serde::Deserialize;
use serde_json::Value;
use tower_http::cors::CorsLayer;

use crate::ghost_tools::GhostPluginRegistry;
use crate::host::{McpGatewayHost, RegisteredMcpServer};
use crate::jsonrpc::JsonRpcRequest;

#[derive(Clone)]
pub struct McpGatewayState {
    pub host: Arc<McpGatewayHost>,
    pub ghost: Arc<GhostPluginRegistry>,
}

impl Default for McpGatewayState {
    fn default() -> Self {
        Self::new()
    }
}

impl McpGatewayState {
    pub fn new() -> Self {
        let host = Arc::new(McpGatewayHost::new());
        let ghost = Arc::new(GhostPluginRegistry::new());
        ghost.install_switchboard_tools(&host);
        Self { host, ghost }
    }
}

#[derive(Debug, Deserialize)]
pub struct DirectToolCallRequest {
    pub name: String,
    #[serde(default)]
    pub arguments: Value,
}

#[derive(Debug, Deserialize)]
pub struct RegisterGhostPluginRequest {
    pub manifest: GhostManifest,
    #[serde(default)]
    pub manual_markdown: Option<String>,
}

pub fn build_router(state: McpGatewayState) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/mcp", post(handle_mcp_rpc))
        .route("/v1/tools", get(list_tools))
        .route("/v1/tools/call", post(call_tool_direct))
        .route("/v1/servers", get(list_servers).post(register_server))
        .route(
            "/v1/ghost/plugins",
            get(list_ghost_plugins).post(register_ghost_plugin),
        )
        .layer(CorsLayer::permissive())
        .with_state(state)
}

async fn health(State(state): State<McpGatewayState>) -> impl IntoResponse {
    Json(serde_json::json!({
        "status": "ok",
        "service": "mateone-mcp-gateway",
        "tools": state.host.list_tools().len(),
        "servers": state.host.list_servers().len(),
    }))
}

async fn handle_mcp_rpc(
    State(state): State<McpGatewayState>,
    Json(req): Json<JsonRpcRequest>,
) -> impl IntoResponse {
    Json(state.host.handle_rpc(req))
}

async fn list_tools(State(state): State<McpGatewayState>) -> impl IntoResponse {
    Json(state.host.list_tools())
}

async fn call_tool_direct(
    State(state): State<McpGatewayState>,
    Json(req): Json<DirectToolCallRequest>,
) -> impl IntoResponse {
    match state.host.call_tool(&req.name, req.arguments) {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(err) => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": err })),
        ),
    }
}

async fn list_servers(State(state): State<McpGatewayState>) -> impl IntoResponse {
    Json(state.host.list_servers())
}

async fn register_server(
    State(state): State<McpGatewayState>,
    Json(server): Json<RegisteredMcpServer>,
) -> impl IntoResponse {
    state.host.register_server(server.clone());
    (StatusCode::CREATED, Json(server))
}

async fn list_ghost_plugins(State(state): State<McpGatewayState>) -> impl IntoResponse {
    Json(state.ghost.list_plugins(false))
}

async fn register_ghost_plugin(
    State(state): State<McpGatewayState>,
    Json(req): Json<RegisterGhostPluginRequest>,
) -> impl IntoResponse {
    let id = req.manifest.id.clone();
    match state
        .ghost
        .register_manifest(req.manifest, req.manual_markdown)
    {
        Ok(()) => (
            StatusCode::CREATED,
            Json(serde_json::json!({ "id": id, "status": "registered" })),
        ),
        Err(errors) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "errors": errors })),
        ),
    }
}
