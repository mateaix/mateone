use std::sync::Arc;

use axum::{
    body::Body,
    extract::{Path, State},
    http::{header, HeaderValue, Request, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use mateone_core::http_security::{
    check_local_request_headers, configured_local_token, extra_allowed_origins_from_env,
    is_allowed_local_origin_env,
};
use mateone_core::protocol::plugin::GhostManifest;
use serde::Deserialize;
use serde_json::Value;
use tower_http::cors::{AllowOrigin, Any, CorsLayer};

use crate::browser::BrowserSessionManager;
use crate::docs::{extract_markdown_outline, install_doc_tools};
use crate::external::{ExternalMcpManager, ExternalMcpServerSpec};
use crate::ghost_tools::GhostPluginRegistry;
use crate::host::{McpGatewayHost, RegisteredMcpServer};
use crate::jsonrpc::{
    JsonRpcRequest, JsonRpcResponse, INVALID_PARAMS, INVALID_REQUEST, METHOD_NOT_FOUND,
};
use crate::mcp_apps::{sanitize_rich_answer, validate_html_csp, McpAppViewStateStore};
use crate::voice::{
    estimate_voice_call_cost, evaluate_refinement_guard, VoiceCallPricingRequest,
};

#[derive(Clone)]
pub struct McpGatewayState {
    pub host: Arc<McpGatewayHost>,
    pub external: Arc<ExternalMcpManager>,
    pub ghost: Arc<GhostPluginRegistry>,
    pub apps: Arc<McpAppViewStateStore>,
    pub browser: Arc<BrowserSessionManager>,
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
        ghost.register_builtin_plugins();
        ghost.install_switchboard_tools(&host);
        let apps = Arc::new(McpAppViewStateStore::new());
        let browser = Arc::new(BrowserSessionManager::new());
        browser.install_browser_tools(&host);
        install_doc_tools(&host);
        crate::memory_tools::install_memory_tools(&host);
        crate::project_tools::install_project_tools(&host);
        crate::orca_tools::install_orca_tools(&host);
        let external = Arc::new(ExternalMcpManager::new());
        Self {
            host,
            external,
            ghost,
            apps,
            browser,
        }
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

#[derive(Debug, Deserialize)]
pub struct HtmlPayloadRequest {
    pub html: String,
}

#[derive(Debug, Deserialize)]
pub struct RichAnswerRequest {
    pub content: String,
}

#[derive(Debug, Deserialize)]
pub struct UpsertViewStateRequest {
    pub session_id: String,
    pub plugin_id: String,
    pub view_key: String,
    pub state: Value,
}

#[derive(Debug, Deserialize)]
pub struct CreateBrowserSessionRequest {
    #[serde(default)]
    pub cdp_endpoint: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct OpenBrowserTabRequest {
    pub url: String,
    #[serde(default)]
    pub title: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct DocOutlineRequest {
    pub markdown: String,
}

#[derive(Debug, Deserialize)]
pub struct VoiceRefineRequest {
    pub raw_transcript: String,
    pub refined_transcript: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalCallRequest {
    pub server: ExternalMcpServerSpec,
    pub tool_name: String,
    #[serde(default)]
    pub arguments: Value,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalSyncRequest {
    #[serde(default)]
    pub servers: Vec<ExternalMcpServerSpec>,
}

pub fn build_router(state: McpGatewayState) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/metrics", get(prometheus_metrics))
        .route("/mcp", post(handle_mcp_rpc))
        .route("/v1/tools", get(list_tools))
        .route("/v1/tools/call", post(call_tool_direct))
        .route("/v1/external/probe", post(probe_external_mcp))
        .route("/v1/external/call", post(call_external_mcp))
        .route("/v1/external/sync", post(sync_external_mcps))
        .route("/v1/servers", get(list_servers).post(register_server))
        .route(
            "/v1/ghost/plugins",
            get(list_ghost_plugins).post(register_ghost_plugin),
        )
        .route("/v1/security/validate-html", post(handle_validate_html))
        .route("/v1/security/sanitize-answer", post(handle_sanitize_answer))
        .route("/v1/apps/view-states", post(handle_upsert_view_state))
        .route(
            "/v1/browser/sessions",
            get(list_browser_sessions).post(create_browser_session),
        )
        .route("/v1/browser/sessions/{id}/tabs", post(open_browser_tab))
        .route("/v1/docs/outline", post(handle_doc_outline))
        .route("/v1/voice/pricing", post(handle_voice_pricing))
        .route("/v1/voice/refine", post(handle_voice_refine))
        .layer(axum::middleware::from_fn(enforce_local_http_security))
        .layer(
            CorsLayer::new()
                .allow_origin(AllowOrigin::predicate(|origin: &HeaderValue, _| {
                    origin
                        .to_str()
                        .map(is_allowed_local_origin_env)
                        .unwrap_or(false)
                }))
                .allow_methods(Any)
                .allow_headers(Any),
        )
        .with_state(state)
}

async fn enforce_local_http_security(req: Request<Body>, next: Next) -> Response {
    let headers = req.headers();
    let extra = extra_allowed_origins_from_env();
    let token = configured_local_token();
    let verdict = check_local_request_headers(
        req.method().as_str(),
        req.uri().path(),
        headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()),
        headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok()),
        headers.get("x-mateone-token").and_then(|v| v.to_str().ok()),
        &extra,
        token.as_deref(),
    );
    if let Some((code, msg)) = verdict.into_http_error() {
        return (
            StatusCode::from_u16(code).unwrap_or(StatusCode::FORBIDDEN),
            msg,
        )
            .into_response();
    }
    next.run(req).await
}

async fn health(State(state): State<McpGatewayState>) -> impl IntoResponse {
    let external_tools = state.external.list_aggregated_tools().len();
    Json(serde_json::json!({
        "status": "ok",
        "service": "mateone-mcp-gateway",
        "tools": state.host.list_tools().len() + external_tools,
        "builtinTools": state.host.list_tools().len(),
        "externalTools": external_tools,
        "servers": state.host.list_servers().len(),
    }))
}

async fn prometheus_metrics(State(state): State<McpGatewayState>) -> impl IntoResponse {
    let body = format!(
        "# TYPE mateone_mcp_tools_total gauge\n\
         mateone_mcp_tools_total {}\n\
         # TYPE mateone_mcp_servers_total gauge\n\
         mateone_mcp_servers_total {}\n\
         # TYPE mateone_ghost_plugins_total gauge\n\
         mateone_ghost_plugins_total {}\n\
         # TYPE mateone_browser_sessions_total gauge\n\
         mateone_browser_sessions_total {}\n",
        state.host.list_tools().len(),
        state.host.list_servers().len(),
        state.ghost.list_plugins(false).len(),
        state.browser.list_sessions().len(),
    );
    (
        StatusCode::OK,
        [(
            axum::http::header::CONTENT_TYPE,
            "text/plain; version=0.0.4; charset=utf-8",
        )],
        body,
    )
}

async fn handle_mcp_rpc(
    State(state): State<McpGatewayState>,
    Json(req): Json<JsonRpcRequest>,
) -> Response {
    if req.id.is_none() || req.method.starts_with("notifications/") {
        return (StatusCode::ACCEPTED, Body::empty()).into_response();
    }
    let id = req.id.clone().unwrap_or(Value::Null);
    if req.jsonrpc != "2.0" {
        return (
            StatusCode::OK,
            Json(JsonRpcResponse::err(id, INVALID_REQUEST, "jsonrpc must be '2.0'")),
        )
            .into_response();
    }
    let resp = match req.method.as_str() {
        "tools/list" => {
            let mut tools = state.host.list_tools();
            tools.extend(state.external.list_aggregated_tools());
            tools.sort_by(|a, b| a.name.cmp(&b.name));
            JsonRpcResponse::ok(id, serde_json::json!({ "tools": tools }))
        }
        "tools/call" => {
            let params = req.params.unwrap_or_else(|| serde_json::json!({}));
            let Some(tool_name) = params.get("name").and_then(|v| v.as_str()) else {
                return (
                    StatusCode::OK,
                    Json(JsonRpcResponse::err(id, INVALID_PARAMS, "missing params.name")),
                )
                    .into_response();
            };
            let args = params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| serde_json::json!({}));
            if let Ok(res) = state.host.call_tool(tool_name, args.clone()) {
                JsonRpcResponse::ok(id, serde_json::to_value(res).unwrap())
            } else if let Some(ext_res) = state.external.call_aggregated_tool(tool_name, args).await {
                match ext_res {
                    Ok(res) => JsonRpcResponse::ok(id, serde_json::to_value(res).unwrap()),
                    Err(err) => JsonRpcResponse::ok(
                        id,
                        serde_json::to_value(crate::jsonrpc::McpToolCallResult::error(err)).unwrap(),
                    ),
                }
            } else {
                JsonRpcResponse::err(id, METHOD_NOT_FOUND, format!("unknown MCP tool: {tool_name}"))
            }
        }
        _ => state.host.handle_rpc(req),
    };
    (StatusCode::OK, Json(resp)).into_response()
}

async fn list_tools(State(state): State<McpGatewayState>) -> impl IntoResponse {
    let mut tools = state.host.list_tools();
    tools.extend(state.external.list_aggregated_tools());
    tools.sort_by(|a, b| a.name.cmp(&b.name));
    Json(tools)
}

async fn call_tool_direct(
    State(state): State<McpGatewayState>,
    Json(req): Json<DirectToolCallRequest>,
) -> impl IntoResponse {
    if let Ok(res) = state.host.call_tool(&req.name, req.arguments.clone()) {
        return (StatusCode::OK, Json(serde_json::to_value(res).unwrap()));
    }
    if let Some(ext_res) = state.external.call_aggregated_tool(&req.name, req.arguments).await {
        return match ext_res {
            Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
            Err(err) => (
                StatusCode::BAD_GATEWAY,
                Json(serde_json::json!({ "error": err })),
            ),
        };
    }
    (
        StatusCode::NOT_FOUND,
        Json(serde_json::json!({ "error": format!("unknown MCP tool: {}", req.name) })),
    )
}

async fn probe_external_mcp(
    State(state): State<McpGatewayState>,
    Json(spec): Json<ExternalMcpServerSpec>,
) -> impl IntoResponse {
    Json(state.external.probe(&spec).await)
}

async fn call_external_mcp(
    State(state): State<McpGatewayState>,
    Json(req): Json<ExternalCallRequest>,
) -> impl IntoResponse {
    match state
        .external
        .call_tool_on_server(&req.server, &req.tool_name, req.arguments)
        .await
    {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "error": err })),
        ),
    }
}

async fn sync_external_mcps(
    State(state): State<McpGatewayState>,
    Json(req): Json<ExternalSyncRequest>,
) -> impl IntoResponse {
    state.external.sync_servers(req.servers).await;
    let tools = state.external.list_aggregated_tools();
    Json(serde_json::json!({
        "ok": true,
        "externalTools": tools.len(),
    }))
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

async fn handle_validate_html(Json(req): Json<HtmlPayloadRequest>) -> impl IntoResponse {
    Json(validate_html_csp(&req.html))
}

async fn handle_sanitize_answer(Json(req): Json<RichAnswerRequest>) -> impl IntoResponse {
    Json(sanitize_rich_answer(&req.content))
}

async fn handle_upsert_view_state(
    State(state): State<McpGatewayState>,
    Json(req): Json<UpsertViewStateRequest>,
) -> impl IntoResponse {
    let saved = state
        .apps
        .upsert(req.session_id, req.plugin_id, req.view_key, req.state);
    (StatusCode::CREATED, Json(saved))
}

async fn list_browser_sessions(State(state): State<McpGatewayState>) -> impl IntoResponse {
    Json(state.browser.list_sessions())
}

async fn create_browser_session(
    State(state): State<McpGatewayState>,
    Json(req): Json<CreateBrowserSessionRequest>,
) -> impl IntoResponse {
    let created = state.browser.create_session(req.cdp_endpoint);
    (StatusCode::CREATED, Json(created))
}

async fn open_browser_tab(
    State(state): State<McpGatewayState>,
    Path(session_id): Path<String>,
    Json(req): Json<OpenBrowserTabRequest>,
) -> impl IntoResponse {
    match state.browser.open_tab(&session_id, &req.url, req.title) {
        Ok(tab) => (StatusCode::CREATED, Json(serde_json::to_value(tab).unwrap())),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": err })),
        ),
    }
}

async fn handle_doc_outline(Json(req): Json<DocOutlineRequest>) -> impl IntoResponse {
    Json(extract_markdown_outline(&req.markdown))
}

async fn handle_voice_pricing(Json(req): Json<VoiceCallPricingRequest>) -> impl IntoResponse {
    Json(estimate_voice_call_cost(&req))
}

async fn handle_voice_refine(Json(req): Json<VoiceRefineRequest>) -> impl IntoResponse {
    Json(evaluate_refinement_guard(
        &req.raw_transcript,
        &req.refined_transcript,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn mcp_notification_returns_202_and_memory_search_is_registered() {
        let state = McpGatewayState::new();
        assert!(state.host.list_tools().iter().any(|t| t.name == "memory_search"));

        let resp = handle_mcp_rpc(
            State(state),
            Json(JsonRpcRequest {
                jsonrpc: "2.0".to_string(),
                id: None,
                method: "notifications/initialized".to_string(),
                params: None,
            }),
        )
        .await;
        assert_eq!(resp.status(), StatusCode::ACCEPTED);
    }
}
