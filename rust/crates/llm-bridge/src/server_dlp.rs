use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{json, Value};

use crate::autopilot::{classify_model_tier, BudgetHardAction, RecordTurnRequest, RouteTier};
use crate::catalog::WireProtocol;
use crate::discovery::{DiscoveredModel, LocalRuntimeKind};
use crate::dlp::{
    is_local_upstream_url, restore_json_placeholders, sanitize_json_payload, scan_and_redact_text,
    DlpAction, DlpConfig, DlpScanRequest, DlpScanResponse, DlpSummary,
};
use crate::server::{discover_local_cached, BridgeState};

pub fn dlp_routes() -> Router<Arc<BridgeState>> {
    Router::new()
        .route("/v1/dlp/config", get(get_dlp_config).put(put_dlp_config))
        .route("/v1/dlp/summary", get(get_dlp_summary))
        .route("/v1/dlp/scan", post(post_dlp_scan))
        .route("/v1/dlp/reset", post(post_dlp_reset))
}

async fn get_dlp_config(State(state): State<Arc<BridgeState>>) -> Json<DlpConfig> {
    Json(state.dlp.config())
}

async fn put_dlp_config(
    State(state): State<Arc<BridgeState>>,
    Json(payload): Json<DlpConfig>,
) -> Json<DlpConfig> {
    Json(state.dlp.update_config(payload))
}

async fn get_dlp_summary(State(state): State<Arc<BridgeState>>) -> Json<DlpSummary> {
    Json(state.dlp.summary())
}

async fn post_dlp_scan(
    State(state): State<Arc<BridgeState>>,
    Json(req): Json<DlpScanRequest>,
) -> Json<DlpScanResponse> {
    let cfg = state.dlp.config();
    let target = req.target_upstream.as_deref().unwrap_or("");
    let local_exempt = cfg.exempt_local_upstreams && !target.is_empty() && is_local_upstream_url(target);

    if !cfg.enabled || cfg.action == DlpAction::Off {
        return Json(DlpScanResponse {
            hit: false,
            local_exempt,
            would_action: "off".to_string(),
            findings: Vec::new(),
            redacted_text: req.text,
            replacement_count: 0,
        });
    }

    if local_exempt {
        if req.record.unwrap_or(false) {
            state
                .dlp
                .record_event("/v1/dlp/scan", "local", target, "local_exempt", &[], 0, false, false);
        }
        return Json(DlpScanResponse {
            hit: false,
            local_exempt: true,
            would_action: "local_exempt".to_string(),
            findings: Vec::new(),
            redacted_text: req.text,
            replacement_count: 0,
        });
    }

    let (redacted_text, outcome) = scan_and_redact_text(&req.text, &cfg);
    let hit = outcome.has_hits();
    let would_action = if !hit {
        "allow"
    } else {
        match cfg.action {
            DlpAction::Off => "off",
            DlpAction::AuditOnly => "audit_only",
            DlpAction::Redact => "redacted",
            DlpAction::RouteLocal => "routed_local",
            DlpAction::Block => "blocked",
        }
    };

    if req.record.unwrap_or(false) {
        state.dlp.record_event(
            "/v1/dlp/scan",
            "simulator",
            if target.is_empty() { "cloud-upstream" } else { target },
            would_action,
            &outcome.categories,
            outcome.replacement_count,
            false,
            hit && cfg.action == DlpAction::RouteLocal,
        );
    }

    let display_text = if hit && matches!(cfg.action, DlpAction::AuditOnly) {
        req.text
    } else {
        redacted_text
    };

    Json(DlpScanResponse {
        hit,
        local_exempt: false,
        would_action: would_action.to_string(),
        findings: outcome.findings,
        redacted_text: display_text,
        replacement_count: outcome.replacement_count,
    })
}

async fn post_dlp_reset(State(state): State<Arc<BridgeState>>) -> Json<DlpSummary> {
    Json(state.dlp.reset_ledger())
}

pub(crate) struct DispatchGuardOutcome {
    pub dlp_action_header: Option<&'static str>,
    pub dlp_replacements: Vec<(String, String)>,
    pub dlp_findings_count: usize,
    pub dlp_event_id: Option<String>,
    pub local_reroute: Option<(String, String, WireProtocol)>,
    pub budget_downgraded: bool,
    pub budget_state: String,
    pub cache_key_model: Option<String>,
    pub cache_key_prompt: Option<String>,
    pub cache_temperature: f64,
}

fn header_eq_ignore_case(headers: &HeaderMap, name: &str, expected: &str) -> bool {
    headers
        .get(name)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.trim().eq_ignore_ascii_case(expected))
}

fn is_cloud_target_for_gates(headers: &HeaderMap, target_upstream_url: &str) -> bool {
    if header_eq_ignore_case(headers, "x-mateone-dlp-enforce", "true")
        || header_eq_ignore_case(headers, "x-mateone-upstream-tier", "cloud")
    {
        return true;
    }
    !is_local_upstream_url(target_upstream_url)
}

fn pick_economy_downgrade_model(req_model: &str, target_upstream_url: &str) -> &'static str {
    let model_l = req_model.to_ascii_lowercase();
    let url_l = target_upstream_url.to_ascii_lowercase();
    if model_l.contains("claude") || url_l.contains("anthropic.com") {
        "claude-haiku-4-5"
    } else if model_l.contains("gpt")
        || model_l.starts_with("o1")
        || model_l.starts_with("o3")
        || model_l.starts_with("o4")
        || url_l.contains("openai.com")
    {
        "gpt-4o-mini"
    } else if model_l.contains("gemini") || url_l.contains("generativelanguage.googleapis.com") {
        "gemini-2.5-flash"
    } else {
        "deepseek-v4-flash"
    }
}

fn pick_local_chat_target(models: &[DiscoveredModel]) -> Option<(String, String, WireProtocol)> {
    let candidates: Vec<&DiscoveredModel> = models
        .iter()
        .filter(|m| !m.id.to_ascii_lowercase().contains("embed"))
        .collect();
    let chosen = candidates
        .iter()
        .find(|m| {
            let l = m.id.to_ascii_lowercase();
            l.contains("qwen") || l.contains("gemma") || l.contains("llama")
        })
        .copied()
        .or_else(|| candidates.first().copied())?;
    let proto = if chosen.runtime == LocalRuntimeKind::Magpie {
        WireProtocol::Anthropic
    } else {
        WireProtocol::OpenaiChat
    };
    Some((chosen.id.clone(), chosen.base_url.clone(), proto))
}

fn extract_prompt_for_cache(payload: &Value) -> Option<String> {
    if let Some(messages) = payload.get("messages").and_then(Value::as_array) {
        let mut parts = Vec::new();
        for msg in messages {
            let role = msg.get("role").and_then(Value::as_str).unwrap_or("user");
            if let Some(content) = msg.get("content").and_then(Value::as_str) {
                parts.push(format!("{role}: {content}"));
            } else if let Some(blocks) = msg.get("content").and_then(Value::as_array) {
                for b in blocks {
                    if let Some(t) = b.get("text").and_then(Value::as_str) {
                        parts.push(format!("{role}: {t}"));
                    }
                }
            }
        }
        if !parts.is_empty() {
            return Some(parts.join("\n"));
        }
    }
    if let Some(input) = payload.get("input") {
        if let Some(s) = input.as_str() {
            return Some(s.to_string());
        }
    }
    if let Some(prompt) = payload.get("prompt").and_then(Value::as_str) {
        return Some(prompt.to_string());
    }
    None
}

fn is_cache_eligible(headers: &HeaderMap, payload: &Value) -> bool {
    if header_eq_ignore_case(headers, "x-mateone-bypass-cache", "true") {
        return false;
    }
    if payload.get("stream").and_then(Value::as_bool) == Some(true) {
        return false;
    }
    if payload
        .get("tools")
        .and_then(Value::as_array)
        .is_some_and(|a| !a.is_empty())
    {
        return false;
    }
    let temp = payload.get("temperature").and_then(Value::as_f64).unwrap_or(0.0);
    temp <= 0.3
}

fn current_unix_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn set_header(headers: &mut HeaderMap, name: &'static str, val: &str) {
    if let Ok(hv) = HeaderValue::from_str(val) {
        headers.insert(name, hv);
    }
}

/// Runs FinOps budget circuit breaker, outbound DLP enforcement, and semantic cache lookup
/// before dispatching a request to an upstream LLM endpoint.
pub(crate) async fn run_pre_dispatch_gates(
    state: &BridgeState,
    headers: &HeaderMap,
    endpoint: &str,
    target_upstream_url: &str,
    payload: &mut Value,
) -> Result<DispatchGuardOutcome, Response> {
    let ap_cfg = state.autopilot.config();
    let dlp_cfg = state.dlp.config();
    let (budget_state, used_usd, budget_usd) = state.autopilot.budget_state();
    let is_cloud = is_cloud_target_for_gates(headers, target_upstream_url);

    let mut outcome = DispatchGuardOutcome {
        dlp_action_header: None,
        dlp_replacements: Vec::new(),
        dlp_findings_count: 0,
        dlp_event_id: None,
        local_reroute: None,
        budget_downgraded: false,
        budget_state: budget_state.clone(),
        cache_key_model: None,
        cache_key_prompt: None,
        cache_temperature: payload.get("temperature").and_then(Value::as_f64).unwrap_or(0.0),
    };

    let req_model = payload
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("unknown")
        .to_string();

    // 1. FinOps Budget Circuit Breaker
    if ap_cfg.enabled && is_cloud && budget_usd > 0.0 && budget_state == "exceeded" {
        match ap_cfg.budget_hard_action {
            BudgetHardAction::WarnOnly => {}
            BudgetHardAction::BlockCloud => {
                let mut resp = (
                    StatusCode::PAYMENT_REQUIRED,
                    Json(json!({
                        "error": {
                            "code": "finops_budget_exceeded",
                            "type": "finops_policy",
                            "message": format!(
                                "Monthly cloud budget reached ({used_usd:.4} / {budget_usd:.2} USD). Cloud dispatch blocked by FinOps circuit breaker."
                            ),
                            "usedUsd": used_usd,
                            "budgetUsd": budget_usd
                        }
                    })),
                )
                    .into_response();
                set_header(resp.headers_mut(), "x-mateone-budget-state", "exceeded");
                return Err(resp);
            }
            BudgetHardAction::Downgrade => {
                let tier = classify_model_tier(&req_model, "");
                if tier == RouteTier::FrontierCloud {
                    let local_report = discover_local_cached(state).await;
                    if let Some(target) = pick_local_chat_target(&local_report.models) {
                        payload["model"] = Value::String(target.0.clone());
                        outcome.local_reroute = Some(target);
                    } else {
                        payload["model"] = Value::String(
                            pick_economy_downgrade_model(&req_model, target_upstream_url).to_string(),
                        );
                    }
                    outcome.budget_downgraded = true;
                    state.autopilot.record_budget_downgrade();
                }
            }
        }
    }

    // 2. Outbound DLP Gate
    if dlp_cfg.enabled && dlp_cfg.action != DlpAction::Off {
        if !is_cloud && dlp_cfg.exempt_local_upstreams {
            state.dlp.record_event(
                endpoint,
                &req_model,
                target_upstream_url,
                "local_exempt",
                &[],
                0,
                false,
                false,
            );
            outcome.dlp_action_header = Some("local_exempt");
        } else {
            let mut probe_clone = payload.clone();
            let scan = sanitize_json_payload(&mut probe_clone, &dlp_cfg);
            if !scan.has_hits() {
                state.dlp.record_event(
                    endpoint,
                    &req_model,
                    target_upstream_url,
                    "allow",
                    &[],
                    0,
                    false,
                    false,
                );
                outcome.dlp_action_header = Some("clean");
            } else {
                outcome.dlp_findings_count = scan.replacement_count;
                match dlp_cfg.action {
                    DlpAction::Off => {}
                    DlpAction::AuditOnly => {
                        state.dlp.record_event(
                            endpoint,
                            &req_model,
                            target_upstream_url,
                            "audit_only",
                            &scan.categories,
                            scan.replacement_count,
                            false,
                            false,
                        );
                        outcome.dlp_action_header = Some("audit_only");
                    }
                    DlpAction::Block => {
                        state.dlp.record_event(
                            endpoint,
                            &req_model,
                            target_upstream_url,
                            "blocked",
                            &scan.categories,
                            scan.replacement_count,
                            false,
                            false,
                        );
                        state.autopilot.record_dlp_protected();
                        let mut resp = (
                            StatusCode::FORBIDDEN,
                            Json(json!({
                                "error": {
                                    "code": "dlp_blocked",
                                    "type": "dlp_policy_violation",
                                    "message": format!(
                                        "Outbound request blocked by DLP policy ({} finding(s) in categories: {}).",
                                        scan.replacement_count,
                                        scan.categories.join(", ")
                                    ),
                                    "categories": scan.categories,
                                    "findingsCount": scan.replacement_count
                                }
                            })),
                        )
                            .into_response();
                        set_header(resp.headers_mut(), "x-mateone-dlp-action", "blocked");
                        set_header(resp.headers_mut(), "x-mateone-budget-state", &outcome.budget_state);
                        return Err(resp);
                    }
                    DlpAction::RouteLocal => {
                        let local_report = discover_local_cached(state).await;
                        if let Some(target) = pick_local_chat_target(&local_report.models) {
                            payload["model"] = Value::String(target.0.clone());
                            outcome.local_reroute = Some(target);
                            state.dlp.record_event(
                                endpoint,
                                &req_model,
                                target_upstream_url,
                                "routed_local",
                                &scan.categories,
                                scan.replacement_count,
                                false,
                                true,
                            );
                            state.autopilot.record_dlp_protected();
                            outcome.dlp_action_header = Some("routed_local");
                        } else if dlp_cfg.strict_local_only {
                            state.dlp.record_event(
                                endpoint,
                                &req_model,
                                target_upstream_url,
                                "blocked_no_local",
                                &scan.categories,
                                scan.replacement_count,
                                false,
                                false,
                            );
                            state.autopilot.record_dlp_protected();
                            let mut resp = (
                                StatusCode::FORBIDDEN,
                                Json(json!({
                                    "error": {
                                        "code": "dlp_blocked_no_local",
                                        "type": "dlp_policy_violation",
                                        "message": "Strict local-only DLP policy blocked sensitive cloud request because no local runtime is online.",
                                        "categories": scan.categories,
                                        "findingsCount": scan.replacement_count
                                    }
                                })),
                            )
                                .into_response();
                            set_header(resp.headers_mut(), "x-mateone-dlp-action", "blocked_no_local");
                            return Err(resp);
                        } else {
                            *payload = probe_clone;
                            outcome.dlp_replacements = scan.replacements;
                            outcome.dlp_event_id = state.dlp.record_event(
                                endpoint,
                                &req_model,
                                target_upstream_url,
                                "redacted_fallback",
                                &scan.categories,
                                scan.replacement_count,
                                false,
                                false,
                            );
                            state.autopilot.record_dlp_protected();
                            outcome.dlp_action_header = Some("redacted_fallback");
                        }
                    }
                    DlpAction::Redact => {
                        *payload = probe_clone;
                        outcome.dlp_replacements = scan.replacements;
                        outcome.dlp_event_id = state.dlp.record_event(
                            endpoint,
                            &req_model,
                            target_upstream_url,
                            "redacted",
                            &scan.categories,
                            scan.replacement_count,
                            false,
                            false,
                        );
                        state.autopilot.record_dlp_protected();
                        outcome.dlp_action_header = Some("redacted");
                    }
                }
            }
        }
    }

    // 3. Live Semantic Cache Lookup (only on clean, non-streaming, low-temp requests)
    if ap_cfg.semantic_cache_enabled
        && outcome.dlp_findings_count == 0
        && outcome.local_reroute.is_none()
        && is_cache_eligible(headers, payload)
    {
        if let Some(prompt_text) = extract_prompt_for_cache(payload) {
            let model_key = payload
                .get("model")
                .and_then(Value::as_str)
                .unwrap_or("default")
                .to_string();
            let now_ms = current_unix_ms();
            if let Some(hit) = state
                .cache
                .get(&model_key, &prompt_text, outcome.cache_temperature, now_ms)
            {
                let (in_tok, out_tok) = extract_usage_tokens(&hit.response);
                state.autopilot.record_turn(RecordTurnRequest {
                    model: model_key,
                    provider: Some("rust-cache".to_string()),
                    input_tokens: in_tok.max(100),
                    output_tokens: out_tok.max(60),
                    cache_hit: Some(true),
                    privacy_routed: Some(false),
                    tier: Some("semantic-cache".to_string()),
                    reason: Some("Served from Rust semantic cache ($0)".to_string()),
                });
                let mut resp = (StatusCode::OK, Json(hit.response)).into_response();
                set_header(resp.headers_mut(), "x-mateone-cache", "hit");
                set_header(resp.headers_mut(), "x-mateone-cache-kind", &hit.match_kind);
                set_header(resp.headers_mut(), "x-mateone-budget-state", &outcome.budget_state);
                if let Some(act) = outcome.dlp_action_header {
                    set_header(resp.headers_mut(), "x-mateone-dlp-action", act);
                }
                return Err(resp);
            }
            outcome.cache_key_model = Some(model_key);
            outcome.cache_key_prompt = Some(prompt_text);
        }
    }

    Ok(outcome)
}

fn extract_usage_tokens(val: &Value) -> (u64, u64) {
    let Some(usage) = val.get("usage") else {
        return (0, 0);
    };
    let in_tok = usage
        .get("input_tokens")
        .or_else(|| usage.get("prompt_tokens"))
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let out_tok = usage
        .get("output_tokens")
        .or_else(|| usage.get("completion_tokens"))
        .and_then(Value::as_u64)
        .unwrap_or(0);
    (in_tok, out_tok)
}

/// Restores reversible DLP placeholders in non-streaming JSON responses, populates
/// the semantic cache when clean, records token usage, and appends observability headers.
pub(crate) fn apply_post_dispatch_headers_and_restore(
    state: &BridgeState,
    outcome: &DispatchGuardOutcome,
    req_payload: &Value,
    resp_json: Option<&mut Value>,
    resp_headers: &mut HeaderMap,
) {
    if let Some(act) = outcome.dlp_action_header {
        set_header(resp_headers, "x-mateone-dlp-action", act);
    }
    set_header(resp_headers, "x-mateone-budget-state", &outcome.budget_state);
    if outcome.budget_downgraded {
        set_header(resp_headers, "x-mateone-budget-downgraded", "true");
    }
    if outcome.cache_key_prompt.is_some() {
        set_header(resp_headers, "x-mateone-cache", "miss");
    }

    if let Some(val) = resp_json {
        if !outcome.dlp_replacements.is_empty() && state.dlp.config().reversible_redaction {
            let restored = restore_json_placeholders(val, &outcome.dlp_replacements);
            if restored > 0 {
                set_header(resp_headers, "x-mateone-dlp-restored", "true");
                if let Some(ref event_id) = outcome.dlp_event_id {
                    state.dlp.mark_event_restored(event_id);
                }
            }
        }
        if let (Some(model_key), Some(prompt_text)) =
            (outcome.cache_key_model.as_deref(), outcome.cache_key_prompt.as_deref())
        {
            if outcome.dlp_findings_count == 0 {
                state.cache.put(
                    model_key,
                    prompt_text,
                    outcome.cache_temperature,
                    val.clone(),
                    current_unix_ms(),
                );
            }
        }
        let (in_tok, out_tok) = extract_usage_tokens(val);
        if in_tok > 0 || out_tok > 0 {
            let model = val
                .get("model")
                .and_then(Value::as_str)
                .or_else(|| req_payload.get("model").and_then(Value::as_str))
                .unwrap_or("unknown");
            state.autopilot.record_turn(RecordTurnRequest {
                model: model.to_string(),
                provider: outcome.local_reroute.as_ref().map(|_| "local".to_string()),
                input_tokens: in_tok,
                output_tokens: out_tok,
                cache_hit: Some(false),
                privacy_routed: Some(outcome.local_reroute.is_some() && !outcome.budget_downgraded),
                tier: outcome.local_reroute.as_ref().map(|_| "local-free".to_string()),
                reason: if outcome.budget_downgraded {
                    Some("Monthly budget exceeded; auto-downgraded turn".to_string())
                } else {
                    None
                },
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};

    use axum::body::Body;
    use axum::http::Request;
    use tower::ServiceExt;
    use uuid::Uuid;

    use super::*;
    use crate::autopilot::CostAutopilotStore;
    use crate::dlp::DlpStore;
    use crate::server::build_router;

    async fn spawn_echo_upstream() -> (String, Arc<AtomicUsize>, Arc<parking_lot::Mutex<String>>) {
        let hits = Arc::new(AtomicUsize::new(0));
        let last_seen = Arc::new(parking_lot::Mutex::new(String::new()));
        let hits_c = hits.clone();
        let seen_c = last_seen.clone();

        let app = Router::new().route(
            "/v1/chat/completions",
            post(move |Json(body): Json<Value>| {
                let hits_c = hits_c.clone();
                let seen_c = seen_c.clone();
                async move {
                    hits_c.fetch_add(1, Ordering::SeqCst);
                    let user_txt = body
                        .pointer("/messages/0/content")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    *seen_c.lock() = user_txt.clone();
                    Json(json!({
                        "id": "chatcmpl-test",
                        "model": body.get("model").and_then(Value::as_str).unwrap_or("test"),
                        "choices": [{
                            "index": 0,
                            "message": { "role": "assistant", "content": format!("Echo: {user_txt}") },
                            "finish_reason": "stop"
                        }],
                        "usage": { "prompt_tokens": 120, "completion_tokens": 40, "total_tokens": 160 }
                    }))
                }
            }),
        );

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        (format!("http://{addr}"), hits, last_seen)
    }

    fn isolated_state() -> BridgeState {
        let dir = std::env::temp_dir().join(format!("mateone-bridge-dlp-{}", Uuid::new_v4()));
        BridgeState {
            autopilot: Arc::new(CostAutopilotStore::new(dir.join("autopilot.json"))),
            dlp: Arc::new(DlpStore::new(dir.join("dlp.json"))),
            ..BridgeState::default()
        }
    }

    #[tokio::test]
    async fn dlp_block_redact_restore_cache_and_budget_gates() {
        let (upstream_url, upstream_hits, last_seen) = spawn_echo_upstream().await;
        let state = isolated_state();
        let app = build_router(state.clone());

        let fake_secret = concat!("sk-", "ant-", "testsecret987654321");

        // 1. Redact + reversible restore
        let req = Request::builder()
            .method("POST")
            .uri("/v1/chat/completions")
            .header("content-type", "application/json")
            .header("x-mateone-upstream-url", &upstream_url)
            .header("x-mateone-dlp-enforce", "true")
            .body(Body::from(
                json!({
                    "model": "claude-sonnet-5-5",
                    "messages": [{ "role": "user", "content": format!("Check key {fake_secret}") }]
                })
                .to_string(),
            ))
            .unwrap();
        let resp = app.clone().oneshot(req).await.unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(resp.headers().get("x-mateone-dlp-action").unwrap(), "redacted");
        assert_eq!(resp.headers().get("x-mateone-dlp-restored").unwrap(), "true");
        assert!(!last_seen.lock().contains(fake_secret));
        assert!(last_seen.lock().contains("<<DLP:API_KEY:"));
        let body_bytes = axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let body_json: Value = serde_json::from_slice(&body_bytes).unwrap();
        assert!(body_json["choices"][0]["message"]["content"]
            .as_str()
            .unwrap()
            .contains(fake_secret));

        // 2. Block mode returns 403 and does NOT hit upstream
        let hits_before_block = upstream_hits.load(Ordering::SeqCst);
        let mut dlp_cfg = state.dlp.config();
        dlp_cfg.action = DlpAction::Block;
        state.dlp.update_config(dlp_cfg);
        let block_req = Request::builder()
            .method("POST")
            .uri("/v1/chat/completions")
            .header("content-type", "application/json")
            .header("x-mateone-upstream-url", &upstream_url)
            .header("x-mateone-dlp-enforce", "true")
            .body(Body::from(
                json!({
                    "model": "claude-sonnet-5-5",
                    "messages": [{ "role": "user", "content": format!("Leak {fake_secret}") }]
                })
                .to_string(),
            ))
            .unwrap();
        let block_resp = app.clone().oneshot(block_req).await.unwrap();
        assert_eq!(block_resp.status(), StatusCode::FORBIDDEN);
        assert_eq!(upstream_hits.load(Ordering::SeqCst), hits_before_block);

        // 3. Semantic cache miss -> hit calls upstream only ONCE
        let hits_before_cache = upstream_hits.load(Ordering::SeqCst);
        for expected in ["miss", "hit"] {
            let cache_req = Request::builder()
                .method("POST")
                .uri("/v1/chat/completions")
                .header("content-type", "application/json")
                .header("x-mateone-upstream-url", &upstream_url)
                .header("x-mateone-dlp-enforce", "true")
                .body(Body::from(
                    json!({
                        "model": "claude-sonnet-5-5",
                        "temperature": 0.0,
                        "messages": [{ "role": "user", "content": "What is the capital of France?" }]
                    })
                    .to_string(),
                ))
                .unwrap();
            let cache_resp = app.clone().oneshot(cache_req).await.unwrap();
            assert_eq!(cache_resp.status(), StatusCode::OK);
            assert_eq!(cache_resp.headers().get("x-mateone-cache").unwrap(), expected);
        }
        assert_eq!(upstream_hits.load(Ordering::SeqCst), hits_before_cache + 1);

        // 4. Budget BlockCloud returns 402
        let mut ap_cfg = state.autopilot.config();
        ap_cfg.monthly_budget_usd = 0.0001;
        ap_cfg.budget_hard_action = BudgetHardAction::BlockCloud;
        state.autopilot.update_config(ap_cfg);
        let budget_req = Request::builder()
            .method("POST")
            .uri("/v1/chat/completions")
            .header("content-type", "application/json")
            .header("x-mateone-upstream-url", &upstream_url)
            .header("x-mateone-dlp-enforce", "true")
            .body(Body::from(
                json!({
                    "model": "claude-opus-5-5",
                    "messages": [{ "role": "user", "content": "Summarize Rust ownership rules." }]
                })
                .to_string(),
            ))
            .unwrap();
        let budget_resp = app.clone().oneshot(budget_req).await.unwrap();
        assert_eq!(budget_resp.status(), StatusCode::PAYMENT_REQUIRED);

        // 5. Local upstream exemption allows request untouched when enforcement header absent
        let local_req = Request::builder()
            .method("POST")
            .uri("/v1/chat/completions")
            .header("content-type", "application/json")
            .header("x-mateone-upstream-url", &upstream_url)
            .body(Body::from(
                json!({
                    "model": "gemma4:latest",
                    "messages": [{ "role": "user", "content": format!("Local debug {fake_secret}") }]
                })
                .to_string(),
            ))
            .unwrap();
        let local_resp = app.oneshot(local_req).await.unwrap();
        assert_eq!(local_resp.status(), StatusCode::OK);
        assert_eq!(
            local_resp.headers().get("x-mateone-dlp-action").unwrap(),
            "local_exempt"
        );
    }

    #[test]
    fn picks_vendor_matched_economy_downgrade_model() {
        assert_eq!(
            pick_economy_downgrade_model("claude-opus-5-5", "https://api.anthropic.com/v1/messages"),
            "claude-haiku-4-5"
        );
        assert_eq!(
            pick_economy_downgrade_model("gpt-6.3-astra", "https://api.openai.com/v1/responses"),
            "gpt-4o-mini"
        );
        assert_eq!(
            pick_economy_downgrade_model("o3-pro", "https://proxy.example.com/v1"),
            "gpt-4o-mini"
        );
        assert_eq!(
            pick_economy_downgrade_model("gemini-2.5-pro", "https://generativelanguage.googleapis.com"),
            "gemini-2.5-flash"
        );
        assert_eq!(
            pick_economy_downgrade_model("custom-frontier", "https://api.deepseek.com/v1"),
            "deepseek-v4-flash"
        );
    }
}
