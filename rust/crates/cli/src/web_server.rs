use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use axum::{
    body::Body,
    extract::State,
    http::{header, Request, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde_json::json;

#[derive(Clone)]
struct WebStaticState {
    web_dir: Option<Arc<PathBuf>>,
}

pub fn mime_for_path(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);
    match ext.as_deref() {
        Some("html" | "htm") => "text/html; charset=utf-8",
        Some("js" | "mjs") => "application/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json" | "map") => "application/json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("ttf") => "font/ttf",
        Some("wasm") => "application/wasm",
        Some("txt") => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

pub fn resolve_web_dist_dir(explicit: Option<&Path>) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(dir) = explicit {
        candidates.push(dir.to_path_buf());
    }
    if let Ok(env_dir) = std::env::var("MATEONE_WEB_DIR") {
        let trimmed = env_dir.trim();
        if !trimmed.is_empty() {
            candidates.push(PathBuf::from(trimmed));
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            candidates.push(exe_dir.join("web-dist"));
            if let Some(prefix) = exe_dir.parent() {
                candidates.push(prefix.join("share").join("mateone").join("web-dist"));
            }
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        let trimmed = home.trim();
        if !trimmed.is_empty() {
            candidates.push(
                PathBuf::from(trimmed)
                    .join(".local")
                    .join("share")
                    .join("mateone")
                    .join("web-dist"),
            );
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("apps").join("web").join("dist"));
        candidates.push(cwd.join("web-dist"));
    }

    candidates
        .into_iter()
        .find(|dir| dir.join("index.html").is_file())
        .map(|dir| std::fs::canonicalize(&dir).unwrap_or(dir))
}

pub fn resolve_safe_asset_path(
    root: &Path,
    request_path: &str,
) -> Result<Option<PathBuf>, StatusCode> {
    let trimmed = request_path.split('?').next().unwrap_or("");
    let lower = trimmed.to_ascii_lowercase();
    if trimmed.contains('\0')
        || trimmed.contains('\\')
        || lower.contains("%2e%2e")
        || lower.contains("%2f")
        || lower.contains("%5c")
    {
        return Err(StatusCode::FORBIDDEN);
    }

    let rel_str = trimmed.trim_start_matches('/');
    let rel = Path::new(rel_str);
    for comp in rel.components() {
        match comp {
            Component::Normal(_) => {}
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(StatusCode::FORBIDDEN);
            }
        }
    }

    let Ok(canonical_root) = std::fs::canonicalize(root) else {
        return Ok(None);
    };
    let candidate = if rel_str.is_empty() {
        canonical_root.join("index.html")
    } else {
        canonical_root.join(rel)
    };
    if !candidate.exists() {
        return Ok(None);
    }
    let Ok(canonical_target) = std::fs::canonicalize(&candidate) else {
        return Ok(None);
    };
    if !canonical_target.starts_with(&canonical_root) {
        return Err(StatusCode::FORBIDDEN);
    }
    if canonical_target.is_dir() {
        let index = canonical_target.join("index.html");
        if index.is_file() {
            return Ok(Some(index));
        }
        return Ok(None);
    }
    Ok(Some(canonical_target))
}

pub fn build_web_router(web_dir: Option<PathBuf>) -> Router {
    let state = WebStaticState {
        web_dir: web_dir.map(Arc::new),
    };
    Router::new()
        .route("/health", get(web_health))
        .fallback(serve_spa_or_asset)
        .with_state(state)
}

async fn web_health(State(state): State<WebStaticState>) -> impl IntoResponse {
    let ready = state
        .web_dir
        .as_ref()
        .is_some_and(|dir| dir.join("index.html").is_file());
    Json(json!({
        "status": "ok",
        "service": "mateone-web-static",
        "ready": ready,
        "webDir": state.web_dir.as_ref().map(|d| d.display().to_string()),
    }))
}

async fn serve_spa_or_asset(
    State(state): State<WebStaticState>,
    req: Request<Body>,
) -> Response {
    let Some(root) = state.web_dir.as_ref() else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Html(
                "<!doctype html><html><body style=\"font-family:system-ui;max-width:640px;margin:48px auto;line-height:1.6\">\
                 <h2>MateOne Web UI bundle not found</h2>\
                 <p>Build the frontend bundle first or specify its directory:</p>\
                 <pre>npm --prefix apps/web run build\nmateone start --web-dir apps/web/dist</pre>\
                 </body></html>",
            ),
        )
            .into_response();
    };

    let req_path = req.uri().path();
    let asset = match resolve_safe_asset_path(root, req_path) {
        Ok(Some(path)) => path,
        Ok(None) => {
            if req_path.starts_with("/assets/") {
                return (StatusCode::NOT_FOUND, "Asset not found").into_response();
            }
            let fallback = root.join("index.html");
            if !fallback.is_file() {
                return (StatusCode::NOT_FOUND, "index.html not found").into_response();
            }
            fallback
        }
        Err(status) => return (status, "Forbidden").into_response(),
    };

    let Ok(bytes) = tokio::fs::read(&asset).await else {
        return (StatusCode::NOT_FOUND, "File not found").into_response();
    };

    let content_type = mime_for_path(&asset);
    let cache_control = if req_path.starts_with("/assets/") && asset.file_name().is_none_or(|n| n != "index.html") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CACHE_CONTROL, cache_control)
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn http_get(addr: std::net::SocketAddr, path: &str) -> String {
        let mut stream = tokio::net::TcpStream::connect(addr).await.unwrap();
        let req = format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n");
        stream.write_all(req.as_bytes()).await.unwrap();
        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await.unwrap();
        String::from_utf8_lossy(&buf).into_owned()
    }

    #[test]
    fn resolves_mime_types_and_blocks_traversal() {
        assert_eq!(
            mime_for_path(Path::new("assets/main.js")),
            "application/javascript; charset=utf-8"
        );
        assert_eq!(
            mime_for_path(Path::new("styles.css")),
            "text/css; charset=utf-8"
        );
        assert_eq!(mime_for_path(Path::new("logo.svg")), "image/svg+xml");

        let root = std::env::temp_dir().join("mateone_web_traversal_test");
        let assets = root.join("assets");
        std::fs::create_dir_all(&assets).unwrap();
        std::fs::write(root.join("index.html"), "<html>ok</html>").unwrap();
        std::fs::write(assets.join("app.js"), "console.log(1);").unwrap();

        assert_eq!(
            resolve_safe_asset_path(&root, "/../etc/passwd"),
            Err(StatusCode::FORBIDDEN)
        );
        assert_eq!(
            resolve_safe_asset_path(&root, "/assets/%2e%2e/secret"),
            Err(StatusCode::FORBIDDEN)
        );
        assert_eq!(
            resolve_safe_asset_path(&root, "/assets\\app.js"),
            Err(StatusCode::FORBIDDEN)
        );
        let resolved = resolve_safe_asset_path(&root, "/assets/app.js")
            .unwrap()
            .unwrap();
        assert!(resolved.ends_with("app.js"));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn serves_spa_routes_assets_and_missing_dir_error() {
        let missing_router = build_web_router(None);
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            axum::serve(listener, missing_router).await.unwrap();
        });
        let health = http_get(addr, "/health").await;
        assert!(health.contains("200 OK"));
        assert!(health.contains("mateone-web-static"));
        let root_resp = http_get(addr, "/").await;
        assert!(root_resp.contains("503 Service Unavailable"));
        server.abort();

        let dir = std::env::temp_dir().join(format!(
            "mateone_web_srv_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(dir.join("assets")).unwrap();
        std::fs::write(dir.join("index.html"), "<!doctype html><div id=\"root\"></div>").unwrap();
        std::fs::write(dir.join("assets").join("app.js"), "console.log('hi');").unwrap();

        let router = build_web_router(Some(dir.clone()));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        });

        let spa_resp = http_get(addr, "/chat?mode=local").await;
        assert!(spa_resp.contains("200 OK"));
        assert!(spa_resp.contains("<div id=\"root\"></div>"));

        let asset_resp = http_get(addr, "/assets/app.js").await;
        assert!(asset_resp.contains("200 OK"));
        assert!(asset_resp.contains("application/javascript"));
        assert!(asset_resp.contains("immutable"));

        let missing_asset = http_get(addr, "/assets/does-not-exist.js").await;
        assert!(missing_asset.contains("404 Not Found"));

        server.abort();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
