use std::convert::Infallible;
use std::sync::Arc;

use axum::body::Body;
use axum::extract::{DefaultBodyLimit, Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::sse::{Event, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures::stream::{self, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::http_guard::{enforce_local_http_security, local_cors_layer};

use crate::autopilot::CostAutopilotStore;
use crate::cache::{
    advise_prompt_caching, PromptCacheAdviseRequest, SemanticResponseCache,
};
use crate::catalog::{all_builtin_models, builtin_providers, WireProtocol};
use crate::compat::{sanitize_deepseek_v4_custom_tools, strip_anthropic_only_fields};
use crate::discovery::{
    build_local_fallback_embeddings, default_local_endpoints, discover_local_models,
    normalize_embedding_inputs, parse_openai_models, DiscoveredModel, LocalDiscoveryReport,
    LocalEndpoint, LocalRuntimeKind,
};
use crate::resilience::{
    build_bridge_http_client, send_upstream_with_retry, BridgeResilienceMetrics,
    ToolUseIdDeduplicator,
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
    pub discovery_cache:
        Arc<tokio::sync::Mutex<Option<(std::time::Instant, LocalDiscoveryReport)>>>,
    pub resilience: Arc<BridgeResilienceMetrics>,
    pub autopilot: Arc<CostAutopilotStore>,
}

impl Default for BridgeState {
    fn default() -> Self {
        Self {
            http: build_bridge_http_client(),
            default_upstream_url: None,
            router: Arc::new(SmartLlmRouter::default()),
            cache: Arc::new(SemanticResponseCache::default()),
            discovery_cache: Arc::new(tokio::sync::Mutex::new(None)),
            resilience: Arc::new(BridgeResilienceMetrics::default()),
            autopilot: Arc::new(CostAutopilotStore::default()),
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
        .route("/v1beta/models/{*rest}", post(handle_gemini_models))
        .route("/v1/embeddings", post(handle_embeddings))
        .merge(crate::server_autopilot::autopilot_routes())
        .layer(DefaultBodyLimit::max(32 * 1024 * 1024))
        .layer(axum::middleware::from_fn(enforce_local_http_security))
        .layer(local_cors_layer())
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
    let res = state.resilience.snapshot();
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
         mateone_llm_bridge_router_open_circuits {}\n\
         # TYPE mateone_llm_bridge_upstream_retries_total counter\n\
         mateone_llm_bridge_upstream_retries_total {}\n\
         # TYPE mateone_llm_bridge_loopback_refused_total counter\n\
         mateone_llm_bridge_loopback_refused_total {}\n\
         # TYPE mateone_llm_bridge_tool_id_rewrites_total counter\n\
         mateone_llm_bridge_tool_id_rewrites_total {}\n\
         # TYPE mateone_llm_bridge_reasoning_recoveries_total counter\n\
         mateone_llm_bridge_reasoning_recoveries_total {}\n",
        stats.entries,
        stats.hits,
        stats.semantic_hits,
        stats.misses,
        targets.len(),
        open_circuits,
        res.upstream_retries,
        res.loopback_refused,
        res.tool_id_rewrites,
        res.reasoning_recoveries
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

/// Singleflight cached local runtime discovery to avoid stampeding Ollama/Magpie/LM Studio ports.
pub(crate) async fn discover_local_cached(state: &BridgeState) -> LocalDiscoveryReport {
    let mut guard = state.discovery_cache.lock().await;
    if let Some((captured_at, ref report)) = *guard {
        if captured_at.elapsed() < LOCAL_DISCOVERY_TTL {
            return report.clone();
        }
    }
    let fresh = discover_local_models(&state.http, &default_local_endpoints()).await;
    *guard = Some((std::time::Instant::now(), fresh.clone()));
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
                                    owned_by: Some("google".into()),
                                    context_window: m
                                        .get("inputTokenLimit")
                                        .and_then(Value::as_u64)
                                        .and_then(|n| u32::try_from(n).ok()),
                                    ..DiscoveredModel::default()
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

async fn handle_messages(
    State(state): State<Arc<BridgeState>>,
    headers: HeaderMap,
    Json(mut payload): Json<Value>,
) -> Response {
    let mut target = parse_target_protocol(&headers, WireProtocol::Anthropic);
    let supports_thinking = header_str(&headers, "x-mateone-supports-thinking")
        .is_some_and(|v| v == "true");
    let mut local_base_override: Option<String> = None;

    if header_str(&headers, "x-mateone-upstream-url").is_none() && state.default_upstream_url.is_none() {
        let report = discover_local_cached(&state).await;
        let requested_model = payload.get("model").and_then(Value::as_str);
        if let Some(chosen) = select_local_chat_model(&report.models, requested_model) {
            payload["model"] = Value::String(chosen.id.clone());
            target = if chosen.runtime == LocalRuntimeKind::Magpie {
                WireProtocol::Anthropic
            } else {
                WireProtocol::OpenaiChat
            };
            local_base_override = Some(chosen.base_url);
        } else {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({
                    "error": "Missing x-mateone-upstream-url header and no local Ollama/Magpie models available"
                })),
            )
                .into_response();
        }
    }

    let model = payload
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("claude-sonnet-4-20250514")
        .to_string();
    let is_stream = payload
        .get("stream")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let deduper = ToolUseIdDeduplicator::from_anthropic_request(&payload);
    let forward_token = local_base_override.is_none();

    strip_anthropic_only_fields(&mut payload, target == WireProtocol::Anthropic, supports_thinking);
    sanitize_deepseek_v4_custom_tools(&mut payload);

    let (upstream_suffix, mut outgoing_body) = match target {
        WireProtocol::Anthropic => ("/v1/messages", payload),
        WireProtocol::OpenaiResponses => ("/v1/responses", anthropic_request_to_responses(&payload)),
        WireProtocol::OpenaiChat => {
            let as_resp = anthropic_request_to_responses(&payload);
            ("/v1/chat/completions", responses_request_to_chat(&as_resp))
        }
        WireProtocol::GoogleGenai => ("/v1/messages", payload),
    };

    let url = match local_base_override {
        Some(base) => format!("{}{}", base.trim_end_matches('/'), upstream_suffix),
        None => match resolve_upstream_url(&headers, &state, upstream_suffix) {
            Ok(u) => u,
            Err(err) => return err,
        },
    };
    optimize_local_ollama_payload(&url, &mut outgoing_body);

    let upstream_resp = match send_upstream_with_retry(
        &state.http,
        &url,
        &headers,
        &outgoing_body,
        forward_token,
        target == WireProtocol::OpenaiResponses,
        &state.resilience,
    )
    .await
    {
        Ok(r) => r,
        Err((status, err_json)) => return (status, Json(err_json)).into_response(),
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
        let resilience = state.resilience.clone();
        let sse_stream = translate_sse_stream(byte_stream, move |ev_name, data, state_opt| {
            let (translator, dedup) = state_opt.get_or_insert_with(|| {
                (
                    ResponsesToAnthropicSseState::new(model.clone()),
                    deduper.clone(),
                )
            });
            let mut events = translator.push_event(&ev_name, &data);
            for (out_ev, out_val) in &mut events {
                if dedup.rewrite_anthropic_event(out_ev, out_val) {
                    resilience.inc_tool_id_rewrite(1);
                }
            }
            events
        });
        return Sse::new(sse_stream).into_response();
    }

    if target == WireProtocol::OpenaiChat {
        let byte_stream = upstream_resp.bytes_stream();
        let resilience = state.resilience.clone();
        let sse_stream = translate_sse_stream(byte_stream, move |_ev_name, data, state_opt| {
            let (chat_to_resp, resp_to_anth, dedup) = state_opt.get_or_insert_with(|| {
                (
                    ChatToResponsesSseState::new(model.clone()),
                    ResponsesToAnthropicSseState::new(model.clone()),
                    deduper.clone(),
                )
            });
            let mut combined = Vec::new();
            for (ev_name, val) in chat_to_resp.push_chunk(&data) {
                combined.extend(resp_to_anth.push_event(&ev_name, &val));
            }
            for (out_ev, out_val) in &mut combined {
                if dedup.rewrite_anthropic_event(out_ev, out_val) {
                    resilience.inc_tool_id_rewrite(1);
                }
            }
            combined
        });
        return Sse::new(sse_stream).into_response();
    }

    if deduper.has_history_ids() {
        let byte_stream = upstream_resp.bytes_stream();
        let resilience = state.resilience.clone();
        let sse_stream = translate_sse_stream(byte_stream, move |ev_name, mut data, state_opt| {
            let dedup = state_opt.get_or_insert_with(|| deduper.clone());
            if dedup.rewrite_anthropic_event(&ev_name, &mut data) {
                resilience.inc_tool_id_rewrite(1);
            }
            vec![(ev_name, data)]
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
    Json(mut payload): Json<Value>,
) -> Response {
    let mut target = parse_target_protocol(&headers, WireProtocol::OpenaiResponses);
    let mut local_base_override: Option<String> = None;

    if header_str(&headers, "x-mateone-upstream-url").is_none() && state.default_upstream_url.is_none() {
        let report = discover_local_cached(&state).await;
        let requested_model = payload.get("model").and_then(Value::as_str);
        if let Some(chosen) = select_local_chat_model(&report.models, requested_model) {
            payload["model"] = Value::String(chosen.id.clone());
            target = if chosen.runtime == LocalRuntimeKind::Magpie {
                WireProtocol::OpenaiResponses
            } else {
                WireProtocol::OpenaiChat
            };
            local_base_override = Some(chosen.base_url);
        }
    }

    let model = payload
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("gpt-5")
        .to_string();
    let is_stream = payload
        .get("stream")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let forward_token = local_base_override.is_none();

    let (upstream_suffix, mut outgoing_body) = match target {
        WireProtocol::OpenaiResponses | WireProtocol::GoogleGenai => ("/v1/responses", payload),
        WireProtocol::Anthropic => ("/v1/messages", responses_request_to_anthropic(&payload)),
        WireProtocol::OpenaiChat => ("/v1/chat/completions", responses_request_to_chat(&payload)),
    };

    let url = match local_base_override {
        Some(base) => format!("{}{}", base.trim_end_matches('/'), upstream_suffix),
        None => match resolve_upstream_url(&headers, &state, upstream_suffix) {
            Ok(u) => u,
            Err(err) => return err,
        },
    };
    sanitize_deepseek_v4_custom_tools(&mut outgoing_body);
    optimize_local_ollama_payload(&url, &mut outgoing_body);

    let upstream_resp = match send_upstream_with_retry(
        &state.http,
        &url,
        &headers,
        &outgoing_body,
        forward_token,
        matches!(target, WireProtocol::OpenaiResponses | WireProtocol::GoogleGenai),
        &state.resilience,
    )
    .await
    {
        Ok(r) => r,
        Err((status, err_json)) => return (status, Json(err_json)).into_response(),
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

fn normalize_gemini_schema_types(val: &Value) -> Value {
    match val {
        Value::Object(map) => {
            let mut out = serde_json::Map::new();
            for (k, v) in map {
                if k == "type" {
                    if let Some(s) = v.as_str() {
                        let mapped = match s.to_ascii_uppercase().as_str() {
                            "OBJECT" => "object",
                            "STRING" => "string",
                            "NUMBER" => "number",
                            "INTEGER" => "integer",
                            "BOOLEAN" => "boolean",
                            "ARRAY" => "array",
                            _ => s,
                        };
                        out.insert(k.clone(), Value::String(mapped.to_string()));
                        continue;
                    }
                }
                out.insert(k.clone(), normalize_gemini_schema_types(v));
            }
            Value::Object(out)
        }
        Value::Array(arr) => Value::Array(arr.iter().map(normalize_gemini_schema_types).collect()),
        other => other.clone(),
    }
}

pub(crate) fn translate_gemini_to_openai_chat(
    payload: &Value,
    target_model: &str,
    stream: bool,
) -> Value {
    let mut messages: Vec<Value> = Vec::new();
    let mut call_seq: usize = 0;
    let mut name_to_id: std::collections::HashMap<String, String> = std::collections::HashMap::new();

    if let Some(sys_parts) = payload
        .pointer("/systemInstruction/parts")
        .and_then(Value::as_array)
    {
        let sys_text: String = sys_parts
            .iter()
            .filter_map(|p| p.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n");
        if !sys_text.trim().is_empty() {
            messages.push(json!({ "role": "system", "content": sys_text }));
        }
    }

    if let Some(contents) = payload.get("contents").and_then(Value::as_array) {
        for item in contents {
            let raw_role = item.get("role").and_then(Value::as_str).unwrap_or("user");
            let parts = item
                .get("parts")
                .and_then(Value::as_array)
                .map(Vec::as_slice)
                .unwrap_or(&[]);
            let mut texts = Vec::new();
            let mut tool_calls = Vec::new();
            let mut tool_responses = Vec::new();

            for part in parts {
                if let Some(txt) = part.get("text").and_then(Value::as_str) {
                    if !txt.is_empty() {
                        texts.push(txt.to_string());
                    }
                }
                if let Some(fc) = part.get("functionCall") {
                    let name = fc
                        .get("name")
                        .and_then(Value::as_str)
                        .unwrap_or("tool")
                        .to_string();
                    let args_val = fc.get("args").cloned().unwrap_or_else(|| json!({}));
                    call_seq += 1;
                    let id = format!("call_gemini_{call_seq}");
                    name_to_id.insert(name.clone(), id.clone());
                    tool_calls.push(json!({
                        "id": id,
                        "type": "function",
                        "function": {
                            "name": name,
                            "arguments": args_val.to_string()
                        }
                    }));
                }
                if let Some(fr) = part.get("functionResponse") {
                    let name = fr
                        .get("name")
                        .and_then(Value::as_str)
                        .unwrap_or("tool")
                        .to_string();
                    let resp_val = fr.get("response").cloned().unwrap_or_else(|| json!({}));
                    let call_id = name_to_id
                        .get(&name)
                        .cloned()
                        .unwrap_or_else(|| format!("call_gemini_{call_seq}"));
                    let content_str = match resp_val {
                        Value::String(s) => s,
                        other => other.to_string(),
                    };
                    tool_responses.push(json!({
                        "role": "tool",
                        "tool_call_id": call_id,
                        "name": name,
                        "content": content_str
                    }));
                }
            }

            if !tool_responses.is_empty() {
                for tr in tool_responses {
                    messages.push(tr);
                }
                if !texts.is_empty() {
                    messages.push(json!({ "role": "user", "content": texts.join("\n") }));
                }
                continue;
            }

            if raw_role == "model" || raw_role == "assistant" {
                let mut msg = json!({
                    "role": "assistant",
                    "content": if texts.is_empty() { Value::Null } else { Value::String(texts.join("")) }
                });
                if !tool_calls.is_empty() {
                    msg["tool_calls"] = Value::Array(tool_calls);
                }
                messages.push(msg);
            } else {
                messages.push(json!({ "role": "user", "content": texts.join("") }));
            }
        }
    }

    let mut out = json!({
        "model": target_model,
        "stream": stream,
        "messages": messages,
    });

    if let Some(tools) = payload.get("tools").and_then(Value::as_array) {
        let mut openai_tools = Vec::new();
        for t in tools {
            if let Some(decls) = t.get("functionDeclarations").and_then(Value::as_array) {
                for decl in decls {
                    let name = decl.get("name").and_then(Value::as_str).unwrap_or("");
                    if name.is_empty() {
                        continue;
                    }
                    let desc = decl.get("description").and_then(Value::as_str).unwrap_or("");
                    let params = decl
                        .get("parameters")
                        .map(normalize_gemini_schema_types)
                        .unwrap_or_else(|| json!({ "type": "object", "properties": {} }));
                    openai_tools.push(json!({
                        "type": "function",
                        "function": {
                            "name": name,
                            "description": desc,
                            "parameters": params
                        }
                    }));
                }
            }
        }
        if !openai_tools.is_empty() {
            out["tools"] = Value::Array(openai_tools);
        }
    }

    if let Some(temp) = payload.pointer("/generationConfig/temperature").and_then(Value::as_f64) {
        out["temperature"] = json!(temp);
    }
    if let Some(max_tok) = payload
        .pointer("/generationConfig/maxOutputTokens")
        .and_then(Value::as_u64)
    {
        out["max_tokens"] = json!(max_tok);
    }

    out
}

fn openai_chat_response_to_gemini(resp: &Value) -> Value {
    let mut parts = Vec::new();
    let msg = resp.pointer("/choices/0/message");
    if let Some(m) = msg {
        if let Some(reasoning) = m
            .get("reasoning_content")
            .or_else(|| m.get("reasoning"))
            .and_then(Value::as_str)
        {
            if !reasoning.is_empty() {
                parts.push(json!({ "text": reasoning, "thought": true }));
            }
        }
        if let Some(text) = m.get("content").and_then(Value::as_str) {
            if !text.is_empty() {
                parts.push(json!({ "text": text }));
            }
        }
        if let Some(tcs) = m.get("tool_calls").and_then(Value::as_array) {
            for tc in tcs {
                if let Some(name) = tc.pointer("/function/name").and_then(Value::as_str) {
                    let args_raw = tc
                        .pointer("/function/arguments")
                        .and_then(Value::as_str)
                        .unwrap_or("{}");
                    let args_val = serde_json::from_str::<Value>(args_raw).unwrap_or_else(|_| json!({}));
                    parts.push(json!({
                        "functionCall": {
                            "name": name,
                            "args": args_val
                        }
                    }));
                }
            }
        }
    }
    if parts.is_empty() {
        parts.push(json!({ "text": "" }));
    }
    let finish = match resp.pointer("/choices/0/finish_reason").and_then(Value::as_str) {
        Some("length") => "MAX_TOKENS",
        _ => "STOP",
    };
    let in_tok = resp.pointer("/usage/prompt_tokens").and_then(Value::as_u64).unwrap_or(0);
    let out_tok = resp.pointer("/usage/completion_tokens").and_then(Value::as_u64).unwrap_or(0);

    json!({
        "candidates": [{
            "content": { "role": "model", "parts": parts },
            "finishReason": finish
        }],
        "usageMetadata": {
            "promptTokenCount": in_tok,
            "candidatesTokenCount": out_tok,
            "totalTokenCount": in_tok + out_tok
        }
    })
}

#[derive(Default)]
struct BufferedToolCall {
    name: String,
    arguments: String,
}

#[derive(Default)]
pub(crate) struct ChatToGeminiSseState {
    tool_calls: std::collections::BTreeMap<usize, BufferedToolCall>,
}

impl ChatToGeminiSseState {
    pub(crate) fn push_chunk(&mut self, data: &Value) -> Vec<(String, Value)> {
        let mut parts = Vec::new();
        if let Some(delta) = data.pointer("/choices/0/delta") {
            if let Some(reasoning) = delta
                .get("reasoning_content")
                .or_else(|| delta.get("reasoning"))
                .and_then(Value::as_str)
            {
                if !reasoning.is_empty() {
                    parts.push(json!({ "text": reasoning, "thought": true }));
                }
            }
            if let Some(text) = delta.get("content").and_then(Value::as_str) {
                if !text.is_empty() {
                    parts.push(json!({ "text": text }));
                }
            }
            if let Some(tcs) = delta.get("tool_calls").and_then(Value::as_array) {
                for tc in tcs {
                    let idx = tc.get("index").and_then(Value::as_u64).unwrap_or(0) as usize;
                    let entry = self.tool_calls.entry(idx).or_default();
                    if let Some(name) = tc.pointer("/function/name").and_then(Value::as_str) {
                        if !name.is_empty() {
                            entry.name = name.to_string();
                        }
                    }
                    if let Some(args) = tc.pointer("/function/arguments").and_then(Value::as_str) {
                        entry.arguments.push_str(args);
                    }
                }
            }
        }

        let finish_raw = data.pointer("/choices/0/finish_reason").and_then(Value::as_str);
        if finish_raw.is_some() && !self.tool_calls.is_empty() {
            let buffered = std::mem::take(&mut self.tool_calls);
            for (_idx, tc) in buffered {
                if tc.name.is_empty() {
                    continue;
                }
                let args_val =
                    serde_json::from_str::<Value>(&tc.arguments).unwrap_or_else(|_| json!({}));
                parts.push(json!({
                    "functionCall": {
                        "name": tc.name,
                        "args": args_val
                    }
                }));
            }
        }

        let mut out = Vec::new();
        let finish_reason = finish_raw.map(|f| if f == "length" { "MAX_TOKENS" } else { "STOP" });
        if !parts.is_empty() || finish_reason.is_some() {
            let mut candidate = json!({
                "content": { "role": "model", "parts": parts }
            });
            if let Some(fr) = finish_reason {
                candidate["finishReason"] = Value::String(fr.to_string());
            }
            let mut frame = json!({ "candidates": [candidate] });
            if let Some(u) = data.get("usage") {
                let in_tok = u.get("prompt_tokens").and_then(Value::as_u64).unwrap_or(0);
                let out_tok = u.get("completion_tokens").and_then(Value::as_u64).unwrap_or(0);
                frame["usageMetadata"] = json!({
                    "promptTokenCount": in_tok,
                    "candidatesTokenCount": out_tok,
                    "totalTokenCount": in_tok + out_tok
                });
            }
            // Omit `event:` line so `@google/genai` SDK `responseLineRE` (`/^\s*data: /`) matches directly
            out.push((String::new(), frame));
        }
        out
    }
}

async fn handle_gemini_models(
    State(state): State<Arc<BridgeState>>,
    headers: HeaderMap,
    Path(rest): Path<String>,
    Json(payload): Json<Value>,
) -> Response {
    let is_stream = rest.ends_with(":streamGenerateContent");
    let requested_model = rest
        .split(':')
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("gemini-2.5-pro");

    // If explicit Google/custom upstream is configured without local redirect, proxy GenAI JSON directly
    let explicit_upstream = header_str(&headers, "x-mateone-upstream-url")
        .or_else(|| state.default_upstream_url.clone());

    let (upstream_url, mut outgoing_body) = if let Some(base) = explicit_upstream {
        let base_trimmed = base.trim_end_matches('/');
        if base_trimmed.contains(":11434") || base_trimmed.contains(":11435") {
            let chat_body = translate_gemini_to_openai_chat(&payload, requested_model, is_stream);
            (format!("{base_trimmed}/v1/chat/completions"), chat_body)
        } else {
            let suffix = format!("/v1beta/models/{rest}");
            let mut target_url = format!("{base_trimmed}{suffix}");
            if is_stream {
                target_url.push_str("?alt=sse");
            }
            return proxy_json_or_stream_with_base(&state, &headers, Some(&target_url), "", payload, true).await;
        }
    } else {
        let report = discover_local_cached(&state).await;
        let Some(chosen) = select_local_chat_model(&report.models, Some(requested_model)) else {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({
                    "error": "No local Ollama/Magpie models available for Gemini Bridge translation"
                })),
            )
                .into_response();
        };
        let chat_body = translate_gemini_to_openai_chat(&payload, &chosen.id, is_stream);
        (
            format!("{}/v1/chat/completions", chosen.base_url.trim_end_matches('/')),
            chat_body,
        )
    };

    optimize_local_ollama_payload(&upstream_url, &mut outgoing_body);
    let upstream_resp = match send_upstream_with_retry(
        &state.http,
        &upstream_url,
        &headers,
        &outgoing_body,
        false,
        false,
        &state.resilience,
    )
    .await
    {
        Ok(r) => r,
        Err((status, err_json)) => return (status, Json(err_json)).into_response(),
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
        return Json(openai_chat_response_to_gemini(&json_body)).into_response();
    }

    let byte_stream = upstream_resp.bytes_stream();
    let sse_stream = translate_sse_stream(byte_stream, |_ev_name, data, state_opt| {
        let translator = state_opt.get_or_insert_with(ChatToGeminiSseState::default);
        translator.push_chunk(&data)
    });
    Sse::new(sse_stream).into_response()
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
        sanitize_deepseek_v4_custom_tools(&mut payload);
        optimize_local_ollama_payload(&url, &mut payload);
    }
    let expects_stream = payload.get("stream").and_then(Value::as_bool) == Some(true);
    match send_upstream_with_retry(
        &state.http,
        &url,
        headers,
        &payload,
        forward_bridge_token,
        suffix == "/v1/responses",
        &state.resilience,
    )
    .await
    {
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
            if status.is_success() {
                crate::server_autopilot::record_proxy_usage_if_json(state, &payload, &bytes);
            }
            Response::builder()
                .status(status)
                .header("content-type", ct)
                .body(Body::from(bytes))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
        }
        Err((status, err_json)) => (status, Json(err_json)).into_response(),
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
                                    let event = if ev.is_empty() {
                                        Event::default().data(val.to_string())
                                    } else {
                                        Event::default().event(ev).data(val.to_string())
                                    };
                                    Ok(event)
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

    #[test]
    fn translates_gemini_request_and_schema_types_to_openai_chat() {
        let req = json!({
            "systemInstruction": { "parts": [{ "text": "Be concise" }] },
            "contents": [
                { "role": "user", "parts": [{ "text": "List files" }] },
                { "role": "model", "parts": [{ "functionCall": { "name": "ls", "args": { "path": "." } } }] },
                { "role": "user", "parts": [{ "functionResponse": { "name": "ls", "response": { "out": "Cargo.toml" } } }] }
            ],
            "tools": [{
                "functionDeclarations": [{
                    "name": "ls",
                    "description": "List dir",
                    "parameters": {
                        "type": "OBJECT",
                        "properties": { "path": { "type": "STRING" } }
                    }
                }]
            }]
        });
        let translated = translate_gemini_to_openai_chat(&req, "gemma4:latest", true);
        assert_eq!(translated["model"], "gemma4:latest");
        assert_eq!(translated["stream"], true);
        assert_eq!(translated["messages"][0]["role"], "system");
        assert_eq!(translated["messages"][2]["role"], "assistant");
        assert_eq!(translated["messages"][3]["role"], "tool");
        assert_eq!(
            translated["tools"][0]["function"]["parameters"]["type"],
            "object"
        );
        assert_eq!(
            translated["tools"][0]["function"]["parameters"]["properties"]["path"]["type"],
            "string"
        );
    }

    #[test]
    fn translates_openai_chat_chunks_to_gemini_sse_parts() {
        let mut st = ChatToGeminiSseState::default();
        let ev_think = st.push_chunk(&json!({
            "choices": [{ "index": 0, "delta": { "reasoning_content": "Step 1" } }]
        }));
        assert_eq!(
            ev_think[0].1["candidates"][0]["content"]["parts"][0],
            json!({ "text": "Step 1", "thought": true })
        );

        let ev_tc_1 = st.push_chunk(&json!({
            "choices": [{ "index": 0, "delta": { "tool_calls": [{ "index": 0, "function": { "name": "read_file", "arguments": "{\"path\":" } }] } }]
        }));
        assert!(ev_tc_1.is_empty());

        let ev_tc_done = st.push_chunk(&json!({
            "choices": [{ "index": 0, "delta": { "tool_calls": [{ "index": 0, "function": { "arguments": "\"README.md\"}" } }] }, "finish_reason": "tool_calls" }]
        }));
        assert_eq!(
            ev_tc_done[0].1["candidates"][0]["content"]["parts"][0],
            json!({ "functionCall": { "name": "read_file", "args": { "path": "README.md" } } })
        );
        assert_eq!(
            ev_tc_done[0].1["candidates"][0]["finishReason"],
            "STOP"
        );
    }
}
