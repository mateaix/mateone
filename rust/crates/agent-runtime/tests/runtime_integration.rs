use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use mateone_agent_runtime::registry::SessionRegistry;
use mateone_agent_runtime::server::{build_router, RuntimeAppState};
use tower::ServiceExt;

#[tokio::test]
async fn agent_runtime_session_turn_and_diff_endpoints() {
    let app = build_router(RuntimeAppState {
        registry: Arc::new(SessionRegistry::new()),
    });

    // Create session
    let create_req = Request::builder()
        .method("POST")
        .uri("/v1/sessions")
        .header("content-type", "application/json")
        .body(Body::from(
            r#"{"session_id":"rt_demo","harness":"claude-code","cwd":"/tmp/demo"}"#,
        ))
        .unwrap();
    let res = app.clone().oneshot(create_req).await.unwrap();
    assert_eq!(res.status(), StatusCode::CREATED);

    // Execute turn
    let turn_req = Request::builder()
        .method("POST")
        .uri("/v1/sessions/rt_demo/turns")
        .header("content-type", "application/json")
        .body(Body::from(
            r#"{"prompt":"Refactor rope buffer","model":"claude-sonnet-4-6"}"#,
        ))
        .unwrap();
    let res = app.clone().oneshot(turn_req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let body = axum::body::to_bytes(res.into_body(), 1024 * 64).await.unwrap();
    let events: serde_json::Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(events.as_array().unwrap().len(), 3);

    // Compute diff
    let diff_req = Request::builder()
        .method("POST")
        .uri("/v1/diff/compute")
        .header("content-type", "application/json")
        .body(Body::from(
            r#"{"before":"a\nb\nc","after":"a\nb2\nc","context_lines":1}"#,
        ))
        .unwrap();
    let res = app.clone().oneshot(diff_req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let body = axum::body::to_bytes(res.into_body(), 1024 * 64).await.unwrap();
    let diff: serde_json::Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(diff["hunks"].as_array().unwrap().len(), 1);

    // Cross-harness handoff from claude-code -> codex
    let handoff_req = Request::builder()
        .method("POST")
        .uri("/v1/sessions/rt_demo/handoff")
        .header("content-type", "application/json")
        .body(Body::from(
            r#"{"target_harness":"codex","reason":"round4_parity_test"}"#,
        ))
        .unwrap();
    let res = app.clone().oneshot(handoff_req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let body = axum::body::to_bytes(res.into_body(), 1024 * 64).await.unwrap();
    let pkg: serde_json::Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(pkg["from_harness"], "claude-code");
    assert_eq!(pkg["to_harness"], "codex");

    // Enqueue 2 matching turns & drain coalesced batch
    for (cid, txt) in [("c1", "Check build"), ("c2", "Check tests")] {
        let q_req = Request::builder()
            .method("POST")
            .uri("/v1/sessions/rt_demo/queue")
            .header("content-type", "application/json")
            .body(Body::from(format!(
                r#"{{"client_id":"{cid}","origin_kind":"session","sender_session_id":"rt_demo","text":"{txt}"}}"#
            )))
            .unwrap();
        let res = app.clone().oneshot(q_req).await.unwrap();
        assert_eq!(res.status(), StatusCode::OK);
    }
    let drain_req = Request::builder()
        .method("POST")
        .uri("/v1/sessions/rt_demo/queue/drain")
        .body(Body::empty())
        .unwrap();
    let res = app.clone().oneshot(drain_req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let body = axum::body::to_bytes(res.into_body(), 1024 * 64).await.unwrap();
    let batch: serde_json::Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(batch["item_count"], 2);
}
