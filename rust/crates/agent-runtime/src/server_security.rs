use axum::{
    body::Body,
    http::{header, HeaderValue, Request, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
};
use mateone_core::http_security::{
    check_local_request_headers, configured_local_token, extra_allowed_origins_from_env,
    is_allowed_local_origin_env,
};
use tower_http::cors::{AllowOrigin, Any, CorsLayer};

pub fn local_cors_layer() -> CorsLayer {
    CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(|origin: &HeaderValue, _| {
            origin
                .to_str()
                .map(is_allowed_local_origin_env)
                .unwrap_or(false)
        }))
        .allow_methods(Any)
        .allow_headers(Any)
}

pub async fn enforce_local_http_security(req: Request<Body>, next: Next) -> Response {
    let headers = req.headers();
    let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
    let auth = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok());
    let x_token = headers
        .get("x-mateone-token")
        .and_then(|v| v.to_str().ok());
    let extra = extra_allowed_origins_from_env();
    let token = configured_local_token();
    let verdict = check_local_request_headers(
        req.method().as_str(),
        req.uri().path(),
        origin,
        auth,
        x_token,
        &extra,
        token.as_deref(),
    );
    if let Some((code, msg)) = verdict.into_http_error() {
        let status = StatusCode::from_u16(code).unwrap_or(StatusCode::FORBIDDEN);
        return (status, msg).into_response();
    }
    next.run(req).await
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use axum::http::Method;
    use tower::ServiceExt;

    use crate::local_store::LocalWorkspaceStore;
    use crate::server::{build_router, RuntimeAppState};

    fn test_router() -> axum::Router {
        let dir = std::env::temp_dir().join(format!(
            "mateone-sec-test-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let store = Arc::new(LocalWorkspaceStore::open_at(dir.join("store.db")));
        build_router(RuntimeAppState::with_local_store(store))
    }

    #[tokio::test]
    async fn blocks_untrusted_origin_and_allows_loopback_origin() {
        let app = test_router();

        let blocked = app
            .clone()
            .oneshot(
                axum::http::Request::builder()
                    .method(Method::GET)
                    .uri("/health")
                    .header("origin", "https://evil.example.com")
                    .body(axum::body::Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(blocked.status(), axum::http::StatusCode::FORBIDDEN);

        let allowed = app
            .clone()
            .oneshot(
                axum::http::Request::builder()
                    .method(Method::GET)
                    .uri("/health")
                    .header("origin", "http://127.0.0.1:5173")
                    .body(axum::body::Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(allowed.status(), axum::http::StatusCode::OK);
        assert_eq!(
            allowed
                .headers()
                .get("access-control-allow-origin")
                .and_then(|v| v.to_str().ok()),
            Some("http://127.0.0.1:5173")
        );

        let no_origin = app
            .oneshot(
                axum::http::Request::builder()
                    .method(Method::GET)
                    .uri("/health")
                    .body(axum::body::Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(no_origin.status(), axum::http::StatusCode::OK);
    }
}
