use std::convert::Infallible;
use std::sync::Arc;

use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::sse::{Event, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures::stream::{self, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tower_http::cors::CorsLayer;

use crate::cache::{
    advise_prompt_caching, PromptCacheAdviseRequest, SemanticResponseCache,
};
use crate::catalog::{all_builtin_models, builtin_providers, WireProtocol};
use crate::compat::strip_anthropic_only_fields;
use crate::discovery::{
    build_local_fallback_embeddings, default_local_endpoints, discover_local_models,
    normalize_embedding_inputs, parse_openai_models, DiscoveredModel, LocalDiscoveryReport,
    LocalEndpoint, LocalRuntimeKind,
};
use crate::router::{RoutingStrategy, SmartLlmRouter};
use crate::translate::anthropic_to_responses::{
    anthropic_request_to_responses, responses_response_to_anthropic, ResponsesToAnthropicSseState,
};
use crate::translate::responses_to_anthropic::{
    anthropic_response_to_responses, responses_request_to_anthropic, AnthropicToResponsesSseState,
};
use crate::translate::responses_to_chat::{
    chat_response_to_responses, responses_request_to_chat, ChatToResponsesSseState,
};

#[derive(Clone)]
pub struct BridgeState {
    pub http: reqwest::Client,
    pub default_upstream_url: Option<String>,
    pub router: Arc<SmartLlmRouter>,
    pub cache: Arc<SemanticResponseCache>,
    pub discovery_cache: Arc<std::sync::Mutex<Option<(std::time::Instant, LocalDiscoveryReport)>>>,
}

impl Default for BridgeState {
    fn default() -> Self {
        Self {
            http: reqwest::Client::new(),
            default_upstream_url: None,
            router: Arc::new(SmartLlmRouter::default()),
            cache: Arc::new(SemanticResponseCache::default()),
            discovery_cache: Arc::new(std::sync::Mutex::new(None)),
        }
    }
}

pub fn build_router(state: BridgeState) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/metrics", get(prometheus_metrics))
        .route("/v1/catalog/providers", get(get_providers))
        .route("/v1/catalog/models", get(get_models))
        .route("/v1/router/targets", get(get_router_targets))
        .route("/v1/router/select", post(select_router_target))
        .route("/v1/router/outcome", post(record_router_outcome))
        .route("/v1/cache/stats", get(get_cache_stats))
        .route("/v1/cache/advise", post(post_cache_advise))
        .route("/v1/discovery/local", get(discover_local_get).post(discover_local_post))
        .route("/v1/providers/probe", post(probe_provider))
        .route("/v1/messages", post(handle_messages))
        .route("/v1/responses", post(handle_responses))
        .route("/v1/chat/completions", post(handle_chat_completions))
        .route("/v1/embeddings", post(handle_embeddings))
        .layer(CorsLayer::permissive())
        .with_state(Arc::new(state))
}

async fn health() -> Json<Value> {
    Json(json!({
        "status": "ok",
        "service": "mateone-llm-bridge",
        "version": env!("CARGO_PKG_VERSION")
    }))
}

pub fn render_prometheus_metrics(state: &BridgeState) -> String {
    let stats = state.cache.stats();
    let targets = state.router.list_targets();
    let open_circuits = targets
        .iter()
        .filter(|t| matches!(t.health.circuit, crate::router::CircuitState::Open { .. }))
        .count();
    format!(
        "# HELP mateone_llm_bridge_cache_entries Active cached entries\n\
         # TYPE mateone_llm_bridge_cache_entries gauge\n\
         mateone_llm_bridge_cache_entries {}\n\
         # TYPE mateone_llm_bridge_cache_hits_total counter\n\
         mateone_llm_bridge_cache_hits_total {}\n\
         # TYPE mateone_llm_bridge_cache_semantic_hits_total counter\n\
         mateone_llm_bridge_cache_semantic_hits_total {}\n\
         # TYPE mateone_llm_bridge_cache_misses_total counter\n\
         mateone_llm_bridge_cache_misses_total {}\n\
         # TYPE mateone_llm_bridge_router_targets_total gauge\n\
         mateone_llm_bridge_router_targets_total {}\n\
         # TYPE mateone_llm_bridge_router_open_circuits gauge\n\
         mateone_llm_bridge_router_open_circuits {}\n",
        stats.entries,
        stats.hits,
        stats.semantic_hits,
        stats.misses,
        targets.len(),
        open_circuits
    )
}

async fn prometheus_metrics(State(state): State<Arc<BridgeState>>) -> impl IntoResponse {
    (
        StatusCode::OK,
        [(
            axum::http::header::CONTENT_TYPE,
            "text/plain; version=0.0.4; charset=utf-8",
        )],
        render_prometheus_metrics(&state),
    )
}

async fn get_providers() -> Json<Value> {
    Json(json!({ "providers": builtin_providers() }))
}

#[derive(Debug, Deserialize)]
struct RouterSelectRequest {
    #[serde(default = "default_strategy")]
    strategy: RoutingStrategy,
    now_ms: Option<i64>,
}

fn default_strategy() -> RoutingStrategy {
    RoutingStrategy::Balanced
}

#[derive(Debug, Deserialize)]
struct RouterOutcomeRequest {
    target_id: String,
    latency_ms: f64,
    ok: bool,
    now_ms: Option<i64>,
}

async fn get_router_targets(State(state): State<Arc<BridgeState>>) -> Json<Value> {
    Json(json!({ "targets": state.router.list_targets() }))
}

async fn select_router_target(
    State(state): State<Arc<BridgeState>>,
    Json(req): Json<RouterSelectRequest>,
) -> impl IntoResponse {
    let now_ms = req.now_ms.unwrap_or(0);
    match state.router.select_target(req.strategy, now_ms) {
        Some(decision) => (StatusCode::OK, Json(json!(decision))).into_response(),
        None => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": "no healthy route target" })),
        )
            .into_response(),
    }
}

async fn record_router_outcome(
    State(state): State<Arc<BridgeState>>,
    Json(req): Json<RouterOutcomeRequest>,
) -> impl IntoResponse {
    let now_ms = req.now_ms.unwrap_or(0);
    match state
        .router
        .record_outcome(&req.target_id, req.latency_ms, req.ok, now_ms)
    {
        Ok(health) => (StatusCode::OK, Json(json!(health))).into_response(),
        Err(err) => (StatusCode::NOT_FOUND, Json(json!({ "error": err }))).into_response(),
    }
}

async fn get_cache_stats(State(state): State<Arc<BridgeState>>) -> Json<Value> {
    Json(json!(state.cache.stats()))
}

async fn post_cache_advise(Json(req): Json<PromptCacheAdviseRequest>) -> Json<Value> {
    Json(json!(advise_prompt_caching(&req)))
}

async fn get_models() -> Json<Value> {
    Json(json!({ "models": all_builtin_models() }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiscoverLocalRequest {
    endpoints: Vec<LocalEndpoint>,
}

const LOCAL_DISCOVERY_TTL: std::time::Duration = std::time::Duration::from_secs(15);

async fn discover_local_cached(state: &BridgeState) -> LocalDiscoveryReport {
    if let Ok(guard) = state.discovery_cache.lock() {
        if let Some((captured_at, ref report)) = *guard {
            if captured_at.elapsed() < LOCAL_DISCOVERY_TTL {
                return report.clone();
            }
        }
    }
    let fresh = discover_local_models(&state.http, &default_local_endpoints()).await;
    if let Ok(mut guard) = state.discovery_cache.lock() {
        *guard = Some((std::time::Instant::now(), fresh.clone()));
    }
    fresh
}

async fn discover_local_get(State(state): State<Arc<BridgeState>>) -> Response {
    let report = discover_local_cached(&state).await;
    Json(report).into_response()
}

async fn discover_local_post(
    State(state): State<Arc<BridgeState>>,
    Json(req): Json<DiscoverLocalRequest>,
) -> Response {
    let endpoints = if req.endpoints.is_empty() {
        default_local_endpoints()
    } else {
        req.endpoints
    };
    let report = discover_local_models(&state.http, &endpoints).await;
    Json(report).into_response()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProbeRequest {
    base_url: String,
    api_key: Option<String>,
    protocol: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProbeResponse {
    reachable: bool,
    detected_protocol: WireProtocol,
    status_code: Option<u16>,
    models_count: usize,
    is_magpie: bool,
    models: Vec<DiscoveredModel>,
}

async fn probe_provider(
    State(state): State<Arc<BridgeState>>,
    Json(req): Json<ProbeRequest>,
) -> Json<ProbeResponse> {
    let base = req.base_url.trim_end_matches('/');
    let hint_proto = req.protocol.as_deref().unwrap_or("").to_lowercase();
    let detected = if hint_proto.contains("anthropic") || base.contains("anthropic") {
        WireProtocol::Anthropic
    } else if hint_proto.contains("google") || base.contains("generativelanguage") {
        WireProtocol::GoogleGenai
    } else if hint_proto.contains("chat") {
        WireProtocol::OpenaiChat
    } else {
        WireProtocol::OpenaiResponses
    };

    let url = if base.ends_with("/v1") || base.ends_with("/v4") || base.ends_with("/v1beta") {
        format!("{base}/models")
    } else if detected == WireProtocol::GoogleGenai {
        format!("{base}/v1beta/models")
    } else {
        format!("{base}/v1/models")
    };

    let mut builder = state.http.get(&url).timeout(std::time::Duration::from_secs(4));
    if let Some(key) = &req.api_key {
        let trimmed = key.trim();
        if !trimmed.is_empty() {
            match detected {
                WireProtocol::Anthropic => {
                    builder = builder
                        .header("x-api-key", trimmed)
                        .header("anthropic-version", "2023-06-01");
                }
                WireProtocol::GoogleGenai => {
                    builder = builder.header("x-goog-api-key", trimmed);
                }
                _ => {
                    builder = builder.bearer_auth(trimmed);
                }
            }
        }
    }

    let is_magpie_url = base.contains(":3425") || base.contains("magpie");
    let runtime_kind = if is_magpie_url {
        LocalRuntimeKind::Magpie
    } else {
        LocalRuntimeKind::Remote
    };

    match builder.send().await {
        Ok(resp) => {
            let code = resp.status().as_u16();
            let reachable = resp.status().is_success();
            let payload = resp.json::<Value>().await.ok();
            let models: Vec<DiscoveredModel> = if let Some(val) = payload.as_ref() {
                let mut found = parse_openai_models(val, runtime_kind, base);
                if found.is_empty() {
                    if let Some(arr) = val.get("models").and_then(Value::as_array) {
                        for m in arr {
                            if let Some(name) = m.get("name").and_then(Value::as_str) {
                                let clean_id = name.strip_prefix("models/").unwrap_or(name);
                                let display = m
                                    .get("displayName")
                                    .and_then(Value::as_str)
                                    .unwrap_or(clean_id)
                                    .to_string();
                                found.push(DiscoveredModel {
                                    id: clean_id.to_string(),
                                    display_name: display,
                                    runtime: runtime_kind,
                                    base_url: base.to_string(),
                                    size_bytes: None,
                                    parameter_size: None,
                                    owned_by: Some("google".into()),
                                    magpie_label: None,
                                    context_window: m
                                        .get("inputTokenLimit")
                                        .and_then(Value::as_u64)
                                        .and_then(|n| u32::try_from(n).ok()),
                                });
                            }
                        }
                    }
                }
                found
            } else {
                Vec::new()
            };
            let is_magpie = is_magpie_url || models.iter().any(|m| m.magpie_label.is_some());
            let models_count = models.len();
            Json(ProbeResponse {
                reachable,
                detected_protocol: detected,
                status_code: Some(code),
                models_count,
                is_magpie,
                models,
            })
        }
        Err(_) => Json(ProbeResponse {
            reachable: false,
            detected_protocol: detected,
            status_code: None,
            models_count: 0,
            is_magpie: is_magpie_url,
            models: Vec::new(),
        }),
    }
}

fn header_str(headers: &HeaderMap, name: &str) -> Option<String> {
    headers
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn parse_target_protocol(headers: &HeaderMap, default: WireProtocol) -> WireProtocol {
    match header_str(headers, "x-mateone-target-protocol").as_deref() {
        Some("anthropic") => WireProtocol::Anthropic,
        Some("openai-responses") | Some("responses") => WireProtocol::OpenaiResponses,
        Some("openai-chat") | Some("chat") => WireProtocol::OpenaiChat,
        _ => default,
    }
}

fn resolve_upstream_url(headers: &HeaderMap, state: &BridgeState, suffix: &str) -> Result<String, Response> {
    let base = header_str(headers, "x-mateone-upstream-url")
        .or_else(|| state.default_upstream_url.clone())
        .ok_or_else(|| {
            (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "Missing x-mateone-upstream-url header" })),
            )
                .into_response()
        })?;
    Ok(format!("{}{}", base.trim_end_matches('/'), suffix))
}

fn copy_auth_headers(src: &HeaderMap, mut req: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
    if let Some(auth) = header_str(src, "authorization") {
        req = req.header("authorization", auth);
    }
    if let Some(xkey) = header_str(src, "x-api-key") {
        req = req.header("x-api-key", xkey);
    }
    req
}

async fn handle_messages(
    State(state): State<Arc<BridgeState>>,
    headers: HeaderMap,
    Json(mut payload): Json<Value>,
) -> Response {
    let target = parse_target_protocol(&headers, WireProtocol::Anthropic);
    let supports_thinking = header_str(&headers, "x-mateone-supports-thinking")
        .is_some_and(|v| v == "true");
    let model = payload
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("claude-sonnet-4-20250514")
        .to_string();
    let is_stream = payload
        .get("stream")
        .and_then(Value::as_bool)
        .unwrap_or(false);

    strip_anthropic_only_fields(&mut payload, target == WireProtocol::Anthropic, supports_thinking);

    let (upstream_suffix, mut outgoing_body) = match target {
        WireProtocol::Anthropic => ("/v1/messages", payload),
        WireProtocol::OpenaiResponses => ("/v1/responses", anthropic_request_to_responses(&payload)),
        WireProtocol::OpenaiChat => {
            let as_resp = anthropic_request_to_responses(&payload);
            ("/v1/chat/completions", responses_request_to_chat(&as_resp))
        }
        WireProtocol::GoogleGenai => ("/v1/messages", payload),
    };

    let url = match resolve_upstream_url(&headers, &state, upstream_suffix) {
        Ok(u) => u,
        Err(err) => return err,
    };
    optimize_local_ollama_payload(&url, &mut outgoing_body);

    let req_builder = copy_auth_headers(&headers, state.http.post(url).json(&outgoing_body));
    let upstream_resp = match req_builder.send().await {
        Ok(r) => r,
        Err(e) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "error": format!("Upstream error: {e}") })),
            )
                .into_response();
        }
    };

    if !upstream_resp.status().is_success() {
        let status = StatusCode::from_u16(upstream_resp.status().as_u16())
            .unwrap_or(StatusCode::BAD_GATEWAY);
        let text = upstream_resp.text().await.unwrap_or_default();
        return (status, Body::from(text)).into_response();
    }

    if !is_stream {
        let json_body: Value = match upstream_resp.json().await {
            Ok(v) => v,
            Err(e) => {
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(json!({ "error": format!("Invalid upstream JSON: {e}") })),
                )
                    .into_response();
            }
        };
        let mapped = match target {
            WireProtocol::Anthropic | WireProtocol::GoogleGenai => json_body,
            WireProtocol::OpenaiResponses => responses_response_to_anthropic(&json_body, &model),
            WireProtocol::OpenaiChat => {
                let as_resp = chat_response_to_responses(&json_body);
                responses_response_to_anthropic(&as_resp, &model)
            }
        };
        return Json(mapped).into_response();
    }

    if target == WireProtocol::OpenaiResponses {
        let byte_stream = upstream_resp.bytes_stream();
        let sse_stream = translate_sse_stream(byte_stream, move |ev_name, data, state_opt| {
            let translator = state_opt.get_or_insert_with(|| ResponsesToAnthropicSseState::new(model.clone()));
            translator.push_event(&ev_name, &data)
        });
        return Sse::new(sse_stream).into_response();
    }

    // Passthrough SSE
    let stream = upstream_resp.bytes_stream().map(|res| {
        res.map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))
    });
    Response::builder()
        .status(StatusCode::OK)
        .header("content-type", "text/event-stream")
        .body(Body::from_stream(stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn handle_responses(
    State(state): State<Arc<BridgeState>>,
    headers: HeaderMap,
    Json(payload): Json<Value>,
) -> Response {
    let target = parse_target_protocol(&headers, WireProtocol::OpenaiResponses);
    let model = payload
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("gpt-5")
        .to_string();
    let is_stream = payload
        .get("stream")
        .and_then(Value::as_bool)
        .unwrap_or(false);

    let (upstream_suffix, mut outgoing_body) = match target {
        WireProtocol::OpenaiResponses | WireProtocol::GoogleGenai => ("/v1/responses", payload),
        WireProtocol::Anthropic => ("/v1/messages", responses_request_to_anthropic(&payload)),
        WireProtocol::OpenaiChat => ("/v1/chat/completions", responses_request_to_chat(&payload)),
    };

    let url = match resolve_upstream_url(&headers, &state, upstream_suffix) {
        Ok(u) => u,
        Err(err) => return err,
    };
    optimize_local_ollama_payload(&url, &mut outgoing_body);

    let req_builder = copy_auth_headers(&headers, state.http.post(url).json(&outgoing_body));
    let upstream_resp = match req_builder.send().await {
        Ok(r) => r,
        Err(e) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "error": format!("Upstream error: {e}") })),
            )
                .into_response();
        }
    };

    if !upstream_resp.status().is_success() {
        let status = StatusCode::from_u16(upstream_resp.status().as_u16())
            .unwrap_or(StatusCode::BAD_GATEWAY);
        let text = upstream_resp.text().await.unwrap_or_default();
        return (status, Body::from(text)).into_response();
    }

    if !is_stream {
        let json_body: Value = match upstream_resp.json().await {
            Ok(v) => v,
            Err(e) => {
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(json!({ "error": format!("Invalid upstream JSON: {e}") })),
                )
                    .into_response();
            }
        };
        let mapped = match target {
            WireProtocol::OpenaiResponses | WireProtocol::GoogleGenai => json_body,
            WireProtocol::Anthropic => anthropic_response_to_responses(&json_body),
            WireProtocol::OpenaiChat => chat_response_to_responses(&json_body),
        };
        return Json(mapped).into_response();
    }

    match target {
        WireProtocol::Anthropic => {
            let byte_stream = upstream_resp.bytes_stream();
            let sse_stream = translate_sse_stream(byte_stream, move |ev_name, data, state_opt| {
                let translator = state_opt.get_or_insert_with(|| AnthropicToResponsesSseState::new(model.clone()));
                translator.push_event(&ev_name, &data)
            });
            Sse::new(sse_stream).into_response()
        }
        WireProtocol::OpenaiChat => {
            let byte_stream = upstream_resp.bytes_stream();
            let sse_stream = translate_sse_stream(byte_stream, move |_ev_name, data, state_opt| {
                let translator = state_opt.get_or_insert_with(|| ChatToResponsesSseState::new(model.clone()));
                translator.push_chunk(&data)
            });
            Sse::new(sse_stream).into_response()
        }
        _ => {
            let stream = upstream_resp.bytes_stream().map(|res| {
                res.map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))
            });
            Response::builder()
                .status(StatusCode::OK)
                .header("content-type", "text/event-stream")
                .body(Body::from_stream(stream))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
        }
    }
}

fn select_local_chat_model(
    models: &[DiscoveredModel],
    requested_model: Option<&str>,
) -> Option<DiscoveredModel> {
    if let Some(req_id) = requested_model.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(exact) = models.iter().find(|m| m.id == req_id) {
            return Some(exact.clone());
        }
    }
    let chat_candidates: Vec<&DiscoveredModel> = models
        .iter()
        .filter(|m| !m.id.to_ascii_lowercase().contains("embed"))
        .collect();
    // Prefer fast tool-friendly chat models over reasoning-only models when no exact match is requested
    chat_candidates
        .iter()
        .find(|m| {
            let lower = m.id.to_ascii_lowercase();
            lower.contains("gemma") || lower.contains("qwen") || lower.contains("llama")
        })
        .copied()
        .or_else(|| chat_candidates.first().copied())
        .or_else(|| models.first())
        .cloned()
}

async fn handle_chat_completions(
    State(state): State<Arc<BridgeState>>,
    headers: HeaderMap,
    Json(mut payload): Json<Value>,
) -> Response {
    if header_str(&headers, "x-mateone-upstream-url").is_none() && state.default_upstream_url.is_none() {
        let report = discover_local_cached(&state).await;
        let requested_model = payload.get("model").and_then(Value::as_str);
        if let Some(chosen) = select_local_chat_model(&report.models, requested_model) {
            payload["model"] = Value::String(chosen.id.clone());
            return proxy_json_or_stream_with_base(
                &state,
                &headers,
                Some(chosen.base_url.as_str()),
                "/v1/chat/completions",
                payload,
                false,
            )
            .await;
        }
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({
                "error": "Missing x-mateone-upstream-url header and no local Ollama/Magpie models available"
            })),
        )
            .into_response();
    }
    proxy_json_or_stream_with_base(&state, &headers, None, "/v1/chat/completions", payload, true).await
}

async fn handle_embeddings(
    State(state): State<Arc<BridgeState>>,
    headers: HeaderMap,
    Json(payload): Json<Value>,
) -> Response {
    if header_str(&headers, "x-mateone-upstream-url").is_none() && state.default_upstream_url.is_none() {
        let model = payload
            .get("model")
            .and_then(Value::as_str)
            .unwrap_or("text-embedding-local");
        let inputs = normalize_embedding_inputs(&payload);
        return Json(build_local_fallback_embeddings(model, &inputs)).into_response();
    }
    proxy_json_or_stream(&state, &headers, "/v1/embeddings", payload).await
}

async fn proxy_json_or_stream(
    state: &BridgeState,
    headers: &HeaderMap,
    suffix: &str,
    payload: Value,
) -> Response {
    proxy_json_or_stream_with_base(state, headers, None, suffix, payload, true).await
}

fn optimize_local_ollama_payload(upstream_base: &str, payload: &mut Value) {
    if !upstream_base.contains(":11434") {
        return;
    }
    let Some(obj) = payload.as_object_mut() else {
        return;
    };
    let model_lower = obj
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_ascii_lowercase();
    let is_reasoning_model = model_lower.contains("r1")
        || model_lower.contains("thinking")
        || model_lower.contains("qwq")
        || model_lower.contains("reason");
    if !is_reasoning_model {
        obj.remove("thinking");
        obj.entry("think".to_string())
            .or_insert_with(|| Value::Bool(false));
        obj.entry("reasoning_effort".to_string())
            .or_insert_with(|| Value::String("none".to_string()));
    }
    obj.entry("keep_alive".to_string())
        .or_insert_with(|| Value::String("10m".to_string()));
}

async fn proxy_json_or_stream_with_base(
    state: &BridgeState,
    headers: &HeaderMap,
    base_override: Option<&str>,
    suffix: &str,
    mut payload: Value,
    forward_bridge_token: bool,
) -> Response {
    let url = match base_override {
        Some(base) => format!("{}{}", base.trim_end_matches('/'), suffix),
        None => match resolve_upstream_url(headers, state, suffix) {
            Ok(u) => u,
            Err(err) => return err,
        },
    };
    if suffix == "/v1/chat/completions" {
        optimize_local_ollama_payload(&url, &mut payload);
    }
    let mut req_builder = state.http.post(url).json(&payload);
    if forward_bridge_token {
        req_builder = copy_auth_headers(headers, req_builder);
    } else if let Some(auth) = header_str(headers, "authorization") {
        if auth != "Bearer mateone-local-bridge" {
            req_builder = req_builder.header("authorization", auth);
        }
    }
    let expects_stream = payload.get("stream").and_then(Value::as_bool) == Some(true);
    match req_builder.send().await {
        Ok(resp) => {
            let status = StatusCode::from_u16(resp.status().as_u16()).unwrap_or(StatusCode::OK);
            let ct = resp
                .headers()
                .get("content-type")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("application/json")
                .to_string();
            if ct.contains("text/event-stream") || (status.is_success() && expects_stream) {
                let byte_stream = resp
                    .bytes_stream()
                    .map(|res| res.map_err(std::io::Error::other));
                return Response::builder()
                    .status(status)
                    .header("content-type", "text/event-stream")
                    .header("cache-control", "no-cache")
                    .header("x-accel-buffering", "no")
                    .body(Body::from_stream(byte_stream))
                    .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
            }
            let bytes = resp.bytes().await.unwrap_or_default();
            Response::builder()
                .status(status)
                .header("content-type", ct)
                .body(Body::from(bytes))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
        }
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": format!("Upstream error: {e}") })),
        )
            .into_response(),
    }
}

fn translate_sse_stream<S, T, F>(
    byte_stream: S,
    translate_fn: F,
) -> impl futures::Stream<Item = Result<Event, Infallible>> + Send
where
    S: futures::Stream<Item = Result<bytes::Bytes, reqwest::Error>> + Unpin + Send + 'static,
    T: Send + 'static,
    F: FnMut(String, Value, &mut Option<T>) -> Vec<(String, Value)> + Send + 'static,
{
    let initial = (byte_stream, String::new(), None::<T>, translate_fn);
    stream::unfold(
        initial,
        |(mut upstream, mut buf, mut t_state, mut translate_fn)| async move {
            loop {
                if let Some(frame_end) = buf.find("\n\n") {
                    let frame = buf[..frame_end].to_string();
                    buf.drain(..frame_end + 2);
                    let mut event_name = String::from("message");
                    let mut data_lines = Vec::new();
                    for line in frame.lines() {
                        let line = line.trim_end_matches('\r');
                        if let Some(rest) = line.strip_prefix("event:") {
                            event_name = rest.trim().to_string();
                        } else if let Some(rest) = line.strip_prefix("data:") {
                            data_lines.push(rest.trim());
                        }
                    }
                    if data_lines.is_empty() {
                        continue;
                    }
                    let raw_data = data_lines.join("\n");
                    if raw_data == "[DONE]" {
                        continue;
                    }
                    if let Ok(parsed) = serde_json::from_str::<Value>(&raw_data) {
                        let out_events = translate_fn(event_name, parsed, &mut t_state);
                        if !out_events.is_empty() {
                            let sse_items: Vec<Result<Event, Infallible>> = out_events
                                .into_iter()
                                .map(|(ev, val)| {
                                    Ok(Event::default().event(ev).data(val.to_string()))
                                })
                                .collect();
                            return Some((
                                stream::iter(sse_items),
                                (upstream, buf, t_state, translate_fn),
                            ));
                        }
                    }
                    continue;
                }

                match upstream.next().await {
                    Some(Ok(chunk)) => {
                        let s = String::from_utf8_lossy(&chunk).replace("\r\n", "\n");
                        buf.push_str(&s);
                    }
                    Some(Err(_)) | None => return None,
                }
            }
        },
    )
    .flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prometheus_metrics_exposition_renders_counters() {
        let state = BridgeState::default();
        let out = render_prometheus_metrics(&state);
        assert!(out.contains("mateone_llm_bridge_cache_entries"));
        assert!(out.contains("mateone_llm_bridge_router_targets_total 3"));
    }

    #[test]
    fn ollama_payload_optimizer_disables_reasoning_for_fast_models_only() {
        let mut gemma = json!({ "model": "gemma4:latest", "messages": [] });
        optimize_local_ollama_payload("http://127.0.0.1:11434/v1/chat/completions", &mut gemma);
        assert_eq!(gemma.get("think").and_then(Value::as_bool), Some(false));
        assert_eq!(
            gemma.get("reasoning_effort").and_then(Value::as_str),
            Some("none")
        );

        let mut r1 = json!({ "model": "deepseek-r1:7b", "messages": [] });
        optimize_local_ollama_payload("http://127.0.0.1:11434/v1/chat/completions", &mut r1);
        assert!(r1.get("think").is_none());
        assert!(r1.get("reasoning_effort").is_none());
    }
}
