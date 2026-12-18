use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use axum::{
    body::Body,
    extract::State,
    http::{header, Method, Request, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde::Serialize;
use serde_json::json;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WebRuntimePorts {
    pub bridge_port: u16,
    pub runtime_port: u16,
    pub relay_port: u16,
    pub mcp_port: u16,
}

impl Default for WebRuntimePorts {
    fn default() -> Self {
        Self {
            bridge_port: crate::DEFAULT_BRIDGE_PORT,
            runtime_port: crate::DEFAULT_RUNTIME_PORT,
            relay_port: crate::DEFAULT_RELAY_PORT,
            mcp_port: crate::DEFAULT_MCP_PORT,
        }
    }
}

#[derive(Clone)]
struct WebStaticState {
    web_dir: Option<Arc<PathBuf>>,
    ports: WebRuntimePorts,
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

fn inject_runtime_ports_into_html(bytes: Vec<u8>, ports: WebRuntimePorts) -> Vec<u8> {
    let Ok(html) = String::from_utf8(bytes.clone()) else {
        return bytes;
    };
    let ports_json = serde_json::to_string(&ports).unwrap_or_default();
    let snippet = format!("<script>window.__MATEONE_LOCAL_PORTS__={ports_json};</script>");
    if let Some(pos) = html.to_ascii_lowercase().find("</head>") {
        let mut out = String::with_capacity(html.len() + snippet.len());
        out.push_str(&html[..pos]);
        out.push_str(&snippet);
        out.push_str(&html[pos..]);
        return out.into_bytes();
    }
    format!("{snippet}{html}").into_bytes()
}

pub fn build_web_router(web_dir: Option<PathBuf>, ports: WebRuntimePorts) -> Router {
    let state = WebStaticState {
        web_dir: web_dir.map(Arc::new),
        ports,
    };
    Router::new()
        .route("/health", get(web_health))
        .route("/__mateone_ports.json", get(web_ports))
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
        "ports": state.ports,
    }))
}

async fn web_ports(State(state): State<WebStaticState>) -> impl IntoResponse {
    Json(state.ports)
}

async fn serve_spa_or_asset(
    State(state): State<WebStaticState>,
    req: Request<Body>,
) -> Response {
    let method = req.method().clone();
    if method != Method::GET && method != Method::HEAD {
        return (
            StatusCode::METHOD_NOT_ALLOWED,
            [(header::ALLOW, "GET, HEAD")],
            "Method Not Allowed",
        )
            .into_response();
    }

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

    let Ok(raw_bytes) = tokio::fs::read(&asset).await else {
        return (StatusCode::NOT_FOUND, "File not found").into_response();
    };

    let is_index_html = asset.file_name().is_some_and(|n| n == "index.html");
    let bytes = if is_index_html {
        inject_runtime_ports_into_html(raw_bytes, state.ports)
    } else {
        raw_bytes
    };

    let content_type = mime_for_path(&asset);
    let cache_control = if req_path.starts_with("/assets/") && !is_index_html {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    let len = bytes.len().to_string();
    let body = if method == Method::HEAD {
        Body::empty()
    } else {
        Body::from(bytes)
    };

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CONTENT_LENGTH, len)
        .header(header::CACHE_CONTROL, cache_control)
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .body(body)
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn http_request(addr: std::net::SocketAddr, method: &str, path: &str) -> String {
        let mut stream = tokio::net::TcpStream::connect(addr).await.unwrap();
        let req = format!("{method} {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n");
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
    async fn serves_spa_routes_ports_head_and_rejects_mutations() {
        let ports = WebRuntimePorts {
            bridge_port: 19081,
            runtime_port: 19082,
            relay_port: 19083,
            mcp_port: 19084,
        };
        let missing_router = build_web_router(None, ports);
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            axum::serve(listener, missing_router).await.unwrap();
        });
        let health = http_request(addr, "GET", "/health").await;
        assert!(health.contains("200 OK"));
        assert!(health.contains("mateone-web-static"));
        let root_resp = http_request(addr, "GET", "/").await;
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
        std::fs::write(
            dir.join("index.html"),
            "<!doctype html><html><head><title>MateOne</title></head><body><div id=\"root\"></div></body></html>",
        )
        .unwrap();
        std::fs::write(dir.join("assets").join("app.js"), "console.log('hi');").unwrap();

        let router = build_web_router(Some(dir.clone()), ports);
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        });

        let ports_resp = http_request(addr, "GET", "/__mateone_ports.json").await;
        assert!(ports_resp.contains("200 OK"));
        assert!(ports_resp.contains("\"runtimePort\":19082"));

        let spa_resp = http_request(addr, "GET", "/chat?mode=local").await;
        assert!(spa_resp.contains("200 OK"));
        assert!(spa_resp.contains("<div id=\"root\"></div>"));
        assert!(spa_resp.contains("window.__MATEONE_LOCAL_PORTS__={\"bridgePort\":19081"));

        let asset_resp = http_request(addr, "GET", "/assets/app.js").await;
        assert!(asset_resp.contains("200 OK"));
        assert!(asset_resp.contains("application/javascript"));
        assert!(asset_resp.contains("immutable"));

        let head_resp = http_request(addr, "HEAD", "/assets/app.js").await;
        assert!(head_resp.contains("200 OK"));
        assert!(head_resp.contains("content-length: 18"));
        assert!(!head_resp.contains("console.log('hi');"));

        let post_resp = http_request(addr, "POST", "/chat").await;
        assert!(post_resp.contains("405 Method Not Allowed"));

        let missing_asset = http_request(addr, "GET", "/assets/does-not-exist.js").await;
        assert!(missing_asset.contains("404 Not Found"));

        server.abort();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
