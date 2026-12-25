use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{get, patch, post},
    Json, Router,
};
use mateone_core::http_security::configured_local_token;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::local_store::marketplace::open_source_catalog_json;
use crate::local_store::{
    CachedMcpTool, LocalMcpServerPublic, LocalMcpServerRecord, LocalWorkspaceStore,
    ToggleEnabledReq, UpsertLocalMcpServerReq, UpsertLocalPluginReq, UpsertLocalSkillReq,
};
use crate::mcp_local_discovery::{
    discover_local_mcps_full, discover_local_mcps_public, discover_mcp_duplicates,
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
            "/v1/local-store/mcp/discover-local",
            get(discover_local_mcps),
        )
        .route(
            "/v1/local-store/mcp/import-local",
            post(import_local_mcps),
        )
        .route(
            "/v1/local-store/mcp/duplicates",
            get(list_mcp_duplicates),
        )
        .route(
            "/v1/local-store/mcp/servers/{id}",
            axum::routing::put(update_mcp_server)
                .patch(toggle_mcp_server)
                .delete(delete_mcp_server),
        )
        .route("/v1/local-store/mcp/servers/{id}/test", post(test_mcp_server))
        .route(
            "/v1/local-store/mcp/servers/{id}/call",
            post(call_mcp_server_tool),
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

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportLocalMcpSelector {
    pub source: String,
    pub name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportLocalMcpReq {
    #[serde(default)]
    pub items: Vec<ImportLocalMcpSelector>,
}

async fn discover_local_mcps(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    let existing = state.local_store.list_mcp_servers();
    Json(discover_local_mcps_public(&existing))
}

async fn list_mcp_duplicates(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    let existing = state.local_store.list_mcp_servers();
    Json(discover_mcp_duplicates(&existing))
}

async fn import_local_mcps(
    State(state): State<RuntimeAppState>,
    Json(req): Json<ImportLocalMcpReq>,
) -> impl IntoResponse {
    let existing = state.local_store.list_mcp_servers();
    let discovered = discover_local_mcps_full(&existing);
    let mut imported: Vec<LocalMcpServerPublic> = Vec::new();
    for sel in req.items {
        let Some(found) = discovered.iter().find(|d| {
            d.public.source.eq_ignore_ascii_case(sel.source.trim())
                && d.public.name.eq_ignore_ascii_case(sel.name.trim())
        }) else {
            continue;
        };
        if let Ok(saved) = state
            .local_store
            .register_mcp_server(found.clone().into_upsert_req())
        {
            imported.push(saved);
        }
    }
    if !imported.is_empty() {
        spawn_gateway_sync(Arc::clone(&state.local_store));
    }
    (
        StatusCode::OK,
        Json(json!({
            "imported": imported,
            "count": imported.len(),
        })),
    )
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CallMcpToolReq {
    pub name: String,
    #[serde(default)]
    pub arguments: Value,
}

fn gateway_base_url() -> String {
    let raw = std::env::var("MATEONE_MCP_GATEWAY_URL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "http://127.0.0.1:8084".to_string());
    let trimmed = raw.trim_end_matches('/');
    trimmed
        .strip_suffix("/mcp")
        .unwrap_or(trimmed)
        .to_string()
}

fn is_loopback_url(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    let Some(rest) = lower.strip_prefix("http://").or_else(|| lower.strip_prefix("https://")) else {
        return false;
    };
    let auth = rest.split('/').next().unwrap_or("");
    auth == "127.0.0.1"
        || auth.starts_with("127.0.0.1:")
        || auth == "localhost"
        || auth.starts_with("localhost:")
        || auth == "[::1]"
        || auth.starts_with("[::1]:")
}

fn is_self_gateway_url(endpoint: &str) -> bool {
    let lower = endpoint.trim().to_ascii_lowercase();
    if !is_loopback_url(&lower) {
        return false;
    }
    let gw_base = gateway_base_url().to_ascii_lowercase();
    let gw_port = gw_base
        .rsplit_once(':')
        .map(|(_, p)| p.split('/').next().unwrap_or("").to_string())
        .unwrap_or_else(|| "8084".to_string());
    let rest = lower
        .strip_prefix("http://")
        .or_else(|| lower.strip_prefix("https://"))
        .unwrap_or("");
    let auth = rest.split('/').next().unwrap_or("");
    auth.ends_with(&format!(":{gw_port}"))
}

fn with_gateway_auth(builder: reqwest::RequestBuilder, url: &str) -> reqwest::RequestBuilder {
    if is_loopback_url(url) {
        if let Some(tok) = configured_local_token() {
            return builder.bearer_auth(tok);
        }
    }
    builder
}

fn parse_env_map(raw: Option<&str>) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    let Some(text) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return out;
    };
    let Ok(val) = serde_json::from_str::<Value>(text) else {
        return out;
    };
    if let Some(obj) = val.as_object() {
        for (k, v) in obj {
            let s = match v {
                Value::String(st) => st.clone(),
                other => other.to_string(),
            };
            out.insert(k.clone(), s);
        }
    }
    out
}

fn record_to_external_spec(rec: &LocalMcpServerRecord) -> Value {
    json!({
        "id": rec.id,
        "name": rec.name,
        "transport": rec.transport,
        "endpointOrCommand": rec.endpoint_or_command,
        "env": parse_env_map(rec.env_json_secret.as_deref()),
        "enabled": rec.enabled,
    })
}

fn parse_cached_tools(val: &Value) -> Vec<CachedMcpTool> {
    val.as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let name = item.get("name")?.as_str()?.trim();
                    if name.is_empty() {
                        return None;
                    }
                    let description = item
                        .get("description")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    let input_schema = item
                        .get("inputSchema")
                        .or_else(|| item.get("input_schema"))
                        .cloned()
                        .unwrap_or_else(|| json!({ "type": "object" }));
                    Some(CachedMcpTool {
                        name: name.to_string(),
                        description,
                        input_schema,
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn spawn_gateway_sync(store: Arc<LocalWorkspaceStore>) {
    tokio::spawn(async move {
        let base = gateway_base_url();
        let url = format!("{base}/v1/external/sync");
        let servers: Vec<Value> = store
            .list_mcp_servers_with_secrets()
            .into_iter()
            .filter(|m| m.enabled && !is_self_gateway_url(&m.endpoint_or_command))
            .map(|m| record_to_external_spec(&m))
            .collect();
        let Ok(client) = reqwest::Client::builder()
            .timeout(Duration::from_secs(15))
            .build()
        else {
            return;
        };
        let _ = with_gateway_auth(client.post(&url), &url)
            .json(&json!({ "servers": servers }))
            .send()
            .await;
    });
}

async fn register_mcp_server(
    State(state): State<RuntimeAppState>,
    Json(req): Json<UpsertLocalMcpServerReq>,
) -> impl IntoResponse {
    match state.local_store.register_mcp_server(req) {
        Ok(m) => {
            spawn_gateway_sync(Arc::clone(&state.local_store));
            (StatusCode::CREATED, Json(serde_json::to_value(m).unwrap()))
        }
        Err(e) => err_resp(StatusCode::BAD_REQUEST, e),
    }
}

async fn update_mcp_server(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<UpsertLocalMcpServerReq>,
) -> impl IntoResponse {
    match state.local_store.update_mcp_server(&id, req) {
        Ok(Some(m)) => {
            spawn_gateway_sync(Arc::clone(&state.local_store));
            (StatusCode::OK, Json(serde_json::to_value(m).unwrap()))
        }
        Ok(None) => err_resp(StatusCode::NOT_FOUND, "mcp_server_not_found"),
        Err(e) => err_resp(StatusCode::BAD_REQUEST, e),
    }
}

async fn toggle_mcp_server(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<ToggleEnabledReq>,
) -> impl IntoResponse {
    match state.local_store.toggle_mcp_server(&id, req.enabled) {
        Ok(Some(m)) => {
            spawn_gateway_sync(Arc::clone(&state.local_store));
            (StatusCode::OK, Json(serde_json::to_value(m).unwrap()))
        }
        Ok(None) => err_resp(StatusCode::NOT_FOUND, "mcp_server_not_found"),
        Err(e) => err_resp(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn delete_mcp_server(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.local_store.delete_mcp_server(&id) {
        Ok(deleted) => {
            if deleted {
                spawn_gateway_sync(Arc::clone(&state.local_store));
            }
            (StatusCode::OK, Json(serde_json::json!({ "deleted": deleted })))
        }
        Err(e) => err_resp(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn test_mcp_server(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let Some(rec) = state.local_store.get_mcp_server_with_secret(&id) else {
        return err_resp(StatusCode::NOT_FOUND, "mcp_server_not_found");
    };
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
    {
        Ok(c) => c,
        Err(e) => return err_resp(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    };
    let base = gateway_base_url();

    if is_self_gateway_url(&rec.endpoint_or_command) {
        let started = Instant::now();
        let tools_url = format!("{base}/v1/tools");
        match with_gateway_auth(client.get(&tools_url), &tools_url)
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                let body: Value = resp.json().await.unwrap_or_else(|_| json!([]));
                let cached = parse_cached_tools(&body);
                let latency_ms = started.elapsed().as_millis() as u64;
                let server = state
                    .local_store
                    .record_mcp_probe_result(&id, true, Some(cached.clone()), None)
                    .ok()
                    .flatten();
                return (
                    StatusCode::OK,
                    Json(json!({
                        "ok": true,
                        "latencyMs": latency_ms,
                        "tools": cached,
                        "error": Value::Null,
                        "server": server,
                    })),
                );
            }
            Ok(resp) => {
                let err = format!("MateOne MCP gateway returned HTTP {}", resp.status());
                let latency_ms = started.elapsed().as_millis() as u64;
                let server = state
                    .local_store
                    .record_mcp_probe_result(&id, false, None, Some(err.clone()))
                    .ok()
                    .flatten();
                return (
                    StatusCode::OK,
                    Json(json!({
                        "ok": false,
                        "latencyMs": latency_ms,
                        "tools": [],
                        "error": err,
                        "server": server,
                    })),
                );
            }
            Err(e) => {
                let err = format!("MateOne MCP gateway unreachable: {e}");
                let latency_ms = started.elapsed().as_millis() as u64;
                let server = state
                    .local_store
                    .record_mcp_probe_result(&id, false, None, Some(err.clone()))
                    .ok()
                    .flatten();
                return (
                    StatusCode::OK,
                    Json(json!({
                        "ok": false,
                        "latencyMs": latency_ms,
                        "tools": [],
                        "error": err,
                        "server": server,
                    })),
                );
            }
        }
    }

    let probe_url = format!("{base}/v1/external/probe");
    let spec = record_to_external_spec(&rec);
    match with_gateway_auth(client.post(&probe_url), &probe_url)
        .json(&spec)
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => {
            let body: Value = resp.json().await.unwrap_or_else(|_| json!({}));
            let ok = body.get("ok").and_then(Value::as_bool).unwrap_or(false);
            let latency_ms = body.get("latencyMs").and_then(Value::as_u64).unwrap_or(0);
            let cached = parse_cached_tools(body.get("tools").unwrap_or(&Value::Null));
            let error = body
                .get("error")
                .and_then(Value::as_str)
                .map(str::to_string);
            let server = state
                .local_store
                .record_mcp_probe_result(
                    &id,
                    ok,
                    ok.then_some(cached.clone()),
                    error.clone(),
                )
                .ok()
                .flatten();
            if ok && rec.enabled {
                spawn_gateway_sync(Arc::clone(&state.local_store));
            }
            (
                StatusCode::OK,
                Json(json!({
                    "ok": ok,
                    "latencyMs": latency_ms,
                    "tools": cached,
                    "error": error,
                    "server": server,
                })),
            )
        }
        Ok(resp) => {
            let err = format!("MCP gateway probe failed (HTTP {})", resp.status());
            let server = state
                .local_store
                .record_mcp_probe_result(&id, false, None, Some(err.clone()))
                .ok()
                .flatten();
            (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "ok": false, "latencyMs": 0, "tools": [], "error": err, "server": server })),
            )
        }
        Err(e) => {
            let err = format!("MCP gateway unreachable: {e}");
            let server = state
                .local_store
                .record_mcp_probe_result(&id, false, None, Some(err.clone()))
                .ok()
                .flatten();
            (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "ok": false, "latencyMs": 0, "tools": [], "error": err, "server": server })),
            )
        }
    }
}

async fn call_mcp_server_tool(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<CallMcpToolReq>,
) -> impl IntoResponse {
    let Some(rec) = state.local_store.get_mcp_server_with_secret(&id) else {
        return err_resp(StatusCode::NOT_FOUND, "mcp_server_not_found");
    };
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(35))
        .build()
    {
        Ok(c) => c,
        Err(e) => return err_resp(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    };
    let base = gateway_base_url();

    let (url, payload) = if is_self_gateway_url(&rec.endpoint_or_command) {
        (
            format!("{base}/v1/tools/call"),
            json!({ "name": req.name, "arguments": req.arguments }),
        )
    } else {
        (
            format!("{base}/v1/external/call"),
            json!({
                "server": record_to_external_spec(&rec),
                "toolName": req.name,
                "arguments": req.arguments,
            }),
        )
    };

    match with_gateway_auth(client.post(&url), &url)
        .json(&payload)
        .send()
        .await
    {
        Ok(resp) => {
            let status = StatusCode::from_u16(resp.status().as_u16())
                .unwrap_or(StatusCode::BAD_GATEWAY);
            let body: Value = resp
                .json()
                .await
                .unwrap_or_else(|_| json!({ "error": "invalid_gateway_response" }));
            (status, Json(body))
        }
        Err(e) => err_resp(
            StatusCode::BAD_GATEWAY,
            format!("MCP gateway unreachable: {e}"),
        ),
    }
}
