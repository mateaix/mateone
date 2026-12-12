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
}
