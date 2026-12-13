use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::extract::State;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::Value;

use crate::autopilot::{
    AutopilotDecideRequest, AutopilotEvent, AutopilotRouteDecision, AutopilotSummary,
    CostAutopilotConfig, RecordTurnRequest,
};
use crate::server::{discover_local_cached, BridgeState};

pub fn autopilot_routes() -> Router<Arc<BridgeState>> {
    Router::new()
        .route("/v1/autopilot/config", get(get_autopilot_config).put(put_autopilot_config))
        .route("/v1/autopilot/summary", get(get_autopilot_summary))
        .route("/v1/autopilot/decide", post(post_autopilot_decide))
        .route("/v1/autopilot/record", post(post_autopilot_record))
        .route("/v1/autopilot/reset", post(post_autopilot_reset))
}

async fn get_autopilot_config(State(state): State<Arc<BridgeState>>) -> Json<CostAutopilotConfig> {
    Json(state.autopilot.config())
}

async fn put_autopilot_config(
    State(state): State<Arc<BridgeState>>,
    Json(payload): Json<CostAutopilotConfig>,
) -> Json<CostAutopilotConfig> {
    Json(state.autopilot.update_config(payload))
}

async fn get_autopilot_summary(State(state): State<Arc<BridgeState>>) -> Json<AutopilotSummary> {
    let cache_stats = state.cache.stats();
    Json(state.autopilot.summary(cache_stats))
}

async fn post_autopilot_decide(
    State(state): State<Arc<BridgeState>>,
    Json(payload): Json<AutopilotDecideRequest>,
) -> Json<AutopilotRouteDecision> {
    let local = discover_local_cached(&state).await;
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    let cache_hit = if state.autopilot.config().semantic_cache_enabled {
        let model = payload.requested_model.as_deref().unwrap_or("default");
        state.cache.peek(model, &payload.prompt, 0.0, now_ms)
    } else {
        false
    };
    Json(state.autopilot.decide_route(&payload, &local.models, cache_hit))
}

async fn post_autopilot_record(
    State(state): State<Arc<BridgeState>>,
    Json(payload): Json<RecordTurnRequest>,
) -> Json<AutopilotEvent> {
    Json(state.autopilot.record_turn(payload))
}

async fn post_autopilot_reset(State(state): State<Arc<BridgeState>>) -> Json<AutopilotSummary> {
    let cache_stats = state.cache.stats();
    Json(state.autopilot.reset_ledger(cache_stats))
}

/// Automatically record token usage from non-streaming bridge responses when available.
pub(crate) fn record_proxy_usage_if_json(
    state: &BridgeState,
    payload: &Value,
    response_bytes: &[u8],
) {
    let Ok(parsed) = serde_json::from_slice::<Value>(response_bytes) else {
        return;
    };
    let Some(usage) = parsed.get("usage") else {
        return;
    };
    let input_tokens = usage
        .get("input_tokens")
        .or_else(|| usage.get("prompt_tokens"))
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let output_tokens = usage
        .get("output_tokens")
        .or_else(|| usage.get("completion_tokens"))
        .and_then(Value::as_u64)
        .unwrap_or(0);
    if input_tokens == 0 && output_tokens == 0 {
        return;
    }
    let model = parsed
        .get("model")
        .and_then(Value::as_str)
        .or_else(|| payload.get("model").and_then(Value::as_str))
        .unwrap_or("unknown");
    state.autopilot.record_turn(RecordTurnRequest {
        model: model.to_string(),
        provider: None,
        input_tokens,
        output_tokens,
        cache_hit: Some(false),
        privacy_routed: Some(false),
        tier: None,
        reason: None,
    });
}
