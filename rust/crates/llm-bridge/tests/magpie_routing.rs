use axum::{body::Body, extract::Request, http::StatusCode, routing::{get, post}, Json, Router};
use reqwest::Client;
use serde_json::{json, Value};
use tokio::net::TcpListener;
use tower::ServiceExt;

use mateone_llm_bridge::discovery::{discover_local_models, LocalEndpoint, LocalRuntimeKind};
use mateone_llm_bridge::server::{build_router, BridgeState};

async fn spawn_mock_magpie() -> (String, tokio::task::JoinHandle<()>) {
    let app = Router::new()
        .route(
            "/v1/models",
            get(|| async {
                Json(json!({
                    "data": [
                        {
                            "id": "sup-a/claude-sonnet-4-6",
                            "owned_by": "sup-a",
                            "display_name": "Sonnet 4.6",
                            "magpie_label": "Sonnet 4.6 · Supplier A",
                            "context_window": 200000,
                            "pricing": { "prompt": "0.000003", "completion": "0.000015" },
                            "supported_parameters": ["tools"]
                        },
                        {
                            "id": "sup-b/gpt-5.4",
                            "owned_by": "sup-b",
                            "display_name": "GPT-5.4",
                            "magpie_label": "GPT-5.4 · Supplier B",
                            "context_window": 272000
                        }
                    ]
                }))
            }),
        )
        .route(
            "/v1/messages",
            post(|Json(body): Json<Value>| async move {
                Json(json!({
                    "id": "msg_mock",
                    "type": "message",
                    "role": "assistant",
                    "model": body.get("model").cloned().unwrap_or(json!("sup-a/claude-sonnet-4-6")),
                    "content": [{ "type": "text", "text": "native-anthropic-ok" }],
                    "usage": { "input_tokens": 12, "output_tokens": 5 }
                }))
            }),
        )
        .route(
            "/v1/responses",
            post(|Json(body): Json<Value>| async move {
                Json(json!({
                    "id": "resp_mock",
                    "object": "response",
                    "model": body.get("model").cloned().unwrap_or(json!("sup-b/gpt-5.4")),
                    "output": [{
                        "type": "message",
                        "role": "assistant",
                        "content": [{ "type": "output_text", "text": "native-responses-ok" }]
                    }],
                    "usage": { "input_tokens": 10, "output_tokens": 4 }
                }))
            }),
        );

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    (format!("http://127.0.0.1:{}", addr.port()), handle)
}

#[tokio::test]
async fn magpie_discovery_and_native_protocol_forwarding_work() {
    let (mock_url, mock_handle) = spawn_mock_magpie().await;
    let client = Client::new();

    let report = discover_local_models(
        &client,
        &[LocalEndpoint {
            runtime: LocalRuntimeKind::Magpie,
            base_url: mock_url.clone(),
        }],
    )
    .await;
    assert_eq!(report.endpoints.len(), 1);
    assert!(report.endpoints[0].reachable);
    assert_eq!(report.models.len(), 2);
    assert_eq!(report.models[0].supplier_label.as_deref(), Some("Supplier A"));
    assert_eq!(report.models[0].native_protocol.as_deref(), Some("anthropic"));
    assert_eq!(report.models[0].input_cost_per_mtok, Some(3.0));
    assert_eq!(report.models[1].native_protocol.as_deref(), Some("openai-responses"));

    let state = BridgeState {
        default_upstream_url: Some(mock_url.clone()),
        ..Default::default()
    };
    let router = build_router(state);

    let msg_req = Request::builder()
        .method("POST")
        .uri("/v1/messages")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({
                "model": "sup-a/claude-sonnet-4-6",
                "max_tokens": 64,
                "messages": [{ "role": "user", "content": "hi" }]
            })
            .to_string(),
        ))
        .unwrap();
    let msg_resp = router.clone().oneshot(msg_req).await.unwrap();
    assert_eq!(msg_resp.status(), StatusCode::OK);
    let msg_bytes = axum::body::to_bytes(msg_resp.into_body(), 65536).await.unwrap();
    let msg_json: Value = serde_json::from_slice(&msg_bytes).unwrap();
    assert_eq!(
        msg_json.pointer("/content/0/text").and_then(Value::as_str),
        Some("native-anthropic-ok")
    );

    let resp_req = Request::builder()
        .method("POST")
        .uri("/v1/responses")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({
                "model": "sup-b/gpt-5.4",
                "input": "hi"
            })
            .to_string(),
        ))
        .unwrap();
    let resp_out = router.oneshot(resp_req).await.unwrap();
    assert_eq!(resp_out.status(), StatusCode::OK);
    let resp_bytes = axum::body::to_bytes(resp_out.into_body(), 65536).await.unwrap();
    let resp_json: Value = serde_json::from_slice(&resp_bytes).unwrap();
    assert_eq!(
        resp_json.pointer("/output/0/content/0/text").and_then(Value::as_str),
        Some("native-responses-ok")
    );

    mock_handle.abort();
}
