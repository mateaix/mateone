use std::convert::Infallible;

use axum::response::sse::{Event, Sse};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures::stream;
use mateone_llm_bridge::server::{build_router, BridgeState};
use serde_json::{json, Value};
use tokio::net::TcpListener;

async fn spawn_server(router: Router) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    format!("http://{addr}")
}

#[tokio::test]
async fn end_to_end_anthropic_to_responses_json_and_sse() {
    let mock_upstream = Router::new().route(
        "/v1/responses",
        post(|Json(req): Json<Value>| async move {
            // Compat proxy must have stripped cache_control & betas before translation
            assert!(req.get("betas").is_none());
            let is_stream = req.get("stream").and_then(Value::as_bool).unwrap_or(false);
            if !is_stream {
                return axum::response::IntoResponse::into_response(Json(json!({
                    "id": "resp_mock_1",
                    "model": "gpt-5",
                    "output": [{
                        "type": "message",
                        "role": "assistant",
                        "content": [{ "type": "output_text", "text": "Translated hello!" }]
                    }],
                    "usage": { "input_tokens": 11, "output_tokens": 4 }
                })));
            }
            let events = vec![
                Ok::<Event, Infallible>(Event::default().event("response.created").data(json!({"type":"response.created","response":{"id":"resp_s1"}}).to_string())),
                Ok(Event::default().event("response.output_text.delta").data(json!({"type":"response.output_text.delta","delta":"Streamed!"}).to_string())),
                Ok(Event::default().event("response.completed").data(json!({"type":"response.completed","response":{"usage":{"output_tokens":2}}}).to_string())),
            ];
            axum::response::IntoResponse::into_response(Sse::new(stream::iter(events)))
        }),
    );

    let upstream_url = spawn_server(mock_upstream).await;
    let bridge_url = spawn_server(build_router(BridgeState::default())).await;
    let client = reqwest::Client::new();

    // 1. Non-streaming Anthropic -> Responses -> Anthropic
    let json_res = client
        .post(format!("{bridge_url}/v1/messages"))
        .header("x-mateone-target-protocol", "openai-responses")
        .header("x-mateone-upstream-url", &upstream_url)
        .json(&json!({
            "model": "gpt-5",
            "betas": ["should-be-stripped"],
            "max_tokens": 256,
            "messages": [{ "role": "user", "content": [{ "type": "text", "text": "Hi", "cache_control": { "type": "ephemeral" } }] }]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(json_res.status(), 200);
    let body: Value = json_res.json().await.unwrap();
    assert_eq!(body["type"], "message");
    assert_eq!(body["content"][0]["text"], "Translated hello!");
    assert_eq!(body["usage"]["input_tokens"], 11);

    // 2. Streaming SSE Anthropic -> Responses -> Anthropic SSE
    let sse_res = client
        .post(format!("{bridge_url}/v1/messages"))
        .header("x-mateone-target-protocol", "openai-responses")
        .header("x-mateone-upstream-url", &upstream_url)
        .json(&json!({
            "model": "gpt-5",
            "stream": true,
            "max_tokens": 256,
            "messages": [{ "role": "user", "content": "Hi" }]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(sse_res.status(), 200);
    let sse_text = sse_res.text().await.unwrap();
    assert!(sse_text.contains("event: message_start"));
    assert!(sse_text.contains("Streamed!"));
    assert!(sse_text.contains("event: message_stop"));
}

#[tokio::test]
async fn end_to_end_responses_to_chat_and_probe() {
    let mock_chat = Router::new()
        .route(
            "/v1/chat/completions",
            post(|Json(req): Json<Value>| async move {
                assert_eq!(req["messages"][0]["role"], "system");
                Json(json!({
                    "id": "chatcmpl-1",
                    "model": "deepseek-chat",
                    "choices": [{
                        "message": { "role": "assistant", "content": "From DeepSeek Chat" },
                        "finish_reason": "stop"
                    }],
                    "usage": { "prompt_tokens": 5, "completion_tokens": 3 }
                }))
            }),
        )
        .route(
            "/v1/models",
            get(|| async { Json(json!({ "data": [{ "id": "deepseek-chat" }, { "id": "deepseek-reasoner" }] })) }),
        );

    let chat_url = spawn_server(mock_chat).await;
    let bridge_url = spawn_server(build_router(BridgeState::default())).await;
    let client = reqwest::Client::new();

    let resp = client
        .post(format!("{bridge_url}/v1/responses"))
        .header("x-mateone-target-protocol", "openai-chat")
        .header("x-mateone-upstream-url", &chat_url)
        .json(&json!({
            "model": "deepseek-chat",
            "instructions": "You are helpful",
            "input": "Say hi"
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 200);
    let body: Value = resp.json().await.unwrap();
    assert_eq!(body["object"], "response");
    assert_eq!(body["output"][0]["content"][0]["text"], "From DeepSeek Chat");

    let probe = client
        .post(format!("{bridge_url}/v1/providers/probe"))
        .json(&json!({ "baseUrl": format!("{chat_url}/v1") }))
        .send()
        .await
        .unwrap();
    let probe_body: Value = probe.json().await.unwrap();
    assert_eq!(probe_body["reachable"], true);
    assert_eq!(probe_body["modelsCount"], 2);
}

#[tokio::test]
async fn end_to_end_local_discovery_and_embedding_proxy() {
    let mock_ollama = Router::new().route(
        "/api/tags",
        get(|| async {
            Json(json!({
                "models": [
                    { "name": "qwen3-coder:32b", "size": 19000000000u64, "details": { "parameter_size": "32B" } }
                ]
            }))
        }),
    );
    let mock_lmstudio = Router::new()
        .route(
            "/v1/models",
            get(|| async { Json(json!({ "data": [{ "id": "llama-3.3-70b" }] })) }),
        )
        .route(
            "/v1/embeddings",
            post(|Json(req): Json<Value>| async move {
                Json(json!({
                    "object": "list",
                    "model": req["model"],
                    "data": [{ "object": "embedding", "index": 0, "embedding": [0.1, 0.2, 0.3] }]
                }))
            }),
        );

    let ollama_url = spawn_server(mock_ollama).await;
    let lmstudio_url = spawn_server(mock_lmstudio).await;
    let bridge_url = spawn_server(build_router(BridgeState::default())).await;
    let client = reqwest::Client::new();

    let disc = client
        .post(format!("{bridge_url}/v1/discovery/local"))
        .json(&json!({
            "endpoints": [
                { "runtime": "ollama", "baseUrl": ollama_url },
                { "runtime": "lm-studio", "baseUrl": lmstudio_url }
            ]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(disc.status(), 200);
    let disc_body: Value = disc.json().await.unwrap();
    assert_eq!(disc_body["models"].as_array().unwrap().len(), 2);

    // Local deterministic fallback embeddings (no upstream header)
    let emb_local = client
        .post(format!("{bridge_url}/v1/embeddings"))
        .json(&json!({ "model": "text-embedding-local", "input": ["hello mateone"] }))
        .send()
        .await
        .unwrap();
    assert_eq!(emb_local.status(), 200);
    let emb_local_body: Value = emb_local.json().await.unwrap();
    assert_eq!(emb_local_body["data"][0]["embedding"].as_array().unwrap().len(), 8);

    // Upstream forwarded embeddings
    let emb_up = client
        .post(format!("{bridge_url}/v1/embeddings"))
        .header("x-mateone-upstream-url", &lmstudio_url)
        .json(&json!({ "model": "bge-m3", "input": "proxy test" }))
        .send()
        .await
        .unwrap();
    assert_eq!(emb_up.status(), 200);
    let emb_up_body: Value = emb_up.json().await.unwrap();
    assert_eq!(emb_up_body["data"][0]["embedding"].as_array().unwrap().len(), 3);
}
