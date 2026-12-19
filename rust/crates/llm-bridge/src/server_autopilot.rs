use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};

use crate::autopilot::{
    AutopilotDecideRequest, AutopilotEvent, AutopilotRouteDecision, AutopilotSummary,
    CostAutopilotConfig, RecordTurnRequest,
};
use crate::server::{discover_local_cached, BridgeState};

pub fn autopilot_routes() -> Router<Arc<BridgeState>> {
    Router::new()
        .route("/metrics", get(prometheus_metrics))
        .route("/v1/autopilot/config", get(get_autopilot_config).put(put_autopilot_config))
        .route("/v1/autopilot/summary", get(get_autopilot_summary))
        .route("/v1/autopilot/decide", post(post_autopilot_decide))
        .route("/v1/autopilot/record", post(post_autopilot_record))
        .route("/v1/autopilot/reset", post(post_autopilot_reset))
}

pub fn render_prometheus_metrics(state: &BridgeState) -> String {
    let stats = state.cache.stats();
    let targets = state.router.list_targets();
    let res = state.resilience.snapshot();
    let ap = state.autopilot.summary(stats.clone());
    let dlp = state.dlp.summary();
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
         mateone_llm_bridge_reasoning_recoveries_total {}\n\
         # TYPE mateone_llm_bridge_dlp_scanned_total counter\n\
         mateone_llm_bridge_dlp_scanned_total {}\n\
         # TYPE mateone_llm_bridge_dlp_hits_total counter\n\
         mateone_llm_bridge_dlp_hits_total {}\n\
         # TYPE mateone_llm_bridge_dlp_redacted_total counter\n\
         mateone_llm_bridge_dlp_redacted_total {}\n\
         # TYPE mateone_llm_bridge_dlp_blocked_total counter\n\
         mateone_llm_bridge_dlp_blocked_total {}\n\
         # TYPE mateone_llm_bridge_budget_downgraded_total counter\n\
         mateone_llm_bridge_budget_downgraded_total {}\n\
         # TYPE mateone_llm_bridge_saved_usd_total gauge\n\
         mateone_llm_bridge_saved_usd_total {:.6}\n",
        stats.entries,
        stats.hits,
        stats.semantic_hits,
        stats.misses,
        targets.len(),
        open_circuits,
        res.upstream_retries,
        res.loopback_refused,
        res.tool_id_rewrites,
        res.reasoning_recoveries,
        dlp.total_scanned,
        dlp.total_hits,
        dlp.total_redacted,
        dlp.total_blocked,
        ap.budget_downgraded_turns,
        ap.total_saved_usd,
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
    let dlp_cfg = state.dlp.config();
    let dlp_action = if dlp_cfg.enabled && dlp_cfg.action != crate::dlp::DlpAction::Off {
        Some(dlp_cfg.action.as_str())
    } else {
        None
    };
    Json(state.autopilot.decide_route(&payload, &local.models, cache_hit, dlp_action))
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

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use super::*;
    use crate::server::{
        optimize_local_ollama_payload, translate_gemini_to_openai_chat, ChatToGeminiSseState,
    };

    #[test]
    fn prometheus_metrics_exposition_renders_counters() {
        let state = BridgeState::default();
        let out = render_prometheus_metrics(&state);
        assert!(out.contains("mateone_llm_bridge_cache_entries"));
        assert!(out.contains("mateone_llm_bridge_router_targets_total 3"));
        assert!(out.contains("mateone_llm_bridge_dlp_scanned_total"));
        assert!(out.contains("mateone_llm_bridge_dlp_blocked_total"));
        assert!(out.contains("mateone_llm_bridge_budget_downgraded_total"));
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
