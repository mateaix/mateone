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
