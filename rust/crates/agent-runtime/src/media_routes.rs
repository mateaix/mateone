use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use axum::extract::Query;
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;

use crate::file_browser::{resolve_confined_path, FileBrowserError};

const MAX_RAW_MEDIA_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Debug, Deserialize)]
pub struct RawFileQuery {
    pub root: String,
    pub path: String,
}

#[derive(Debug, Deserialize)]
pub struct OpenNativeRequest {
    pub root: String,
    pub path: String,
    #[serde(default)]
    pub reveal: bool,
}

pub fn media_routes() -> Router<crate::server::RuntimeAppState> {
    Router::new()
        .route("/v1/files/raw", get(files_raw))
        .route("/v1/files/open-native", post(files_open_native))
}

fn map_media_error(err: FileBrowserError) -> (StatusCode, Json<serde_json::Value>) {
    let status = match err {
        FileBrowserError::PathTraversal => StatusCode::FORBIDDEN,
        FileBrowserError::NotFound(_) => StatusCode::NOT_FOUND,
        FileBrowserError::BinaryFile => StatusCode::UNPROCESSABLE_ENTITY,
        FileBrowserError::InvalidInput(_) => StatusCode::BAD_REQUEST,
        FileBrowserError::PayloadTooLarge(_) => StatusCode::PAYLOAD_TOO_LARGE,
        FileBrowserError::Io(_) => StatusCode::INTERNAL_SERVER_ERROR,
    };
    (status, Json(serde_json::json!({ "error": err.to_string() })))
}

fn guess_mime_type(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("bmp") => "image/bmp",
        Some("ico") => "image/x-icon",
        Some("svg") => "image/svg+xml",
        Some("glb") => "model/gltf-binary",
        Some("gltf") => "model/gltf+json",
        Some("obj") | Some("mtl") => "text/plain; charset=utf-8",
        Some("pdf") => "application/pdf",
        _ => "application/octet-stream",
    }
}

fn read_raw_confined_bytes(root: &Path, rel_path: &str) -> Result<(Vec<u8>, &'static str), FileBrowserError> {
    let target = resolve_confined_path(root, rel_path)?;
    let meta = fs::metadata(&target)?;
    if !meta.is_file() {
        return Err(FileBrowserError::InvalidInput("Path is not a regular file".into()));
    }
    if meta.len() > MAX_RAW_MEDIA_BYTES {
        return Err(FileBrowserError::PayloadTooLarge(meta.len().to_string()));
    }
    let bytes = fs::read(&target)?;
    Ok((bytes, guess_mime_type(&target)))
}

pub async fn files_raw(Query(q): Query<RawFileQuery>) -> impl IntoResponse {
    match read_raw_confined_bytes(&PathBuf::from(&q.root), &q.path) {
        Ok((bytes, mime)) => {
            let mut resp = (StatusCode::OK, bytes).into_response();
            let headers = resp.headers_mut();
            headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(mime));
            headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            headers.insert(
                header::X_CONTENT_TYPE_OPTIONS,
                HeaderValue::from_static("nosniff"),
            );
            resp
        }
        Err(err) => map_media_error(err).into_response(),
    }
}

fn spawn_open_native(target: &Path, reveal: bool) -> std::io::Result<()> {
    #[cfg(target_os = "macos")]
    {
        let mut cmd = Command::new("open");
        if reveal {
            cmd.arg("-R").arg(target);
        } else {
            cmd.arg(target);
        }
        cmd.spawn()?;
        return Ok(());
    }
    #[cfg(target_os = "windows")]
    {
        let mut cmd = if reveal {
            let mut c = Command::new("explorer");
            c.arg(format!("/select,{}", target.display()));
            c
        } else {
            let mut c = Command::new("cmd");
            c.args(["/C", "start", ""]).arg(target);
            c
        };
        cmd.spawn()?;
        return Ok(());
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let open_target = if reveal {
            target.parent().unwrap_or(target)
        } else {
            target
        };
        Command::new("xdg-open").arg(open_target).spawn()?;
        Ok(())
    }
}

pub async fn files_open_native(Json(req): Json<OpenNativeRequest>) -> impl IntoResponse {
    let target = match resolve_confined_path(&PathBuf::from(&req.root), &req.path) {
        Ok(p) => p,
        Err(err) => return map_media_error(err).into_response(),
    };
    if !target.exists() {
        return map_media_error(FileBrowserError::NotFound(req.path)).into_response();
    }
    match spawn_open_native(&target, req.reveal) {
        Ok(()) => (
            StatusCode::OK,
            Json(serde_json::json!({
                "ok": true,
                "path": target.to_string_lossy(),
                "revealed": req.reveal,
            })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn raw_media_rejects_traversal_and_missing_files() {
        let base = std::env::temp_dir().join(format!("mateone_media_test_{}", Uuid::new_v4().simple()));
        fs::create_dir_all(&base).unwrap();

        let err_trav = read_raw_confined_bytes(&base, "../etc/passwd").unwrap_err();
        assert!(matches!(err_trav, FileBrowserError::PathTraversal));

        let err_missing = read_raw_confined_bytes(&base, "nope.png").unwrap_err();
        assert!(matches!(err_missing, FileBrowserError::NotFound(_)));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn raw_media_serves_png_and_glb_with_correct_mime() {
        let base = std::env::temp_dir().join(format!("mateone_media_ok_{}", Uuid::new_v4().simple()));
        fs::create_dir_all(&base).unwrap();

        let png_bytes = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0x00];
        let glb_bytes = vec![b'g', b'l', b'T', b'F', 2, 0, 0, 0, 12, 0, 0, 0];
        fs::write(base.join("render.png"), &png_bytes).unwrap();
        fs::write(base.join("beijing.glb"), &glb_bytes).unwrap();

        let (got_png, png_mime) = read_raw_confined_bytes(&base, "render.png").unwrap();
        assert_eq!(png_mime, "image/png");
        assert_eq!(got_png, png_bytes);

        let (got_glb, glb_mime) = read_raw_confined_bytes(&base, "beijing.glb").unwrap();
        assert_eq!(glb_mime, "model/gltf-binary");
        assert_eq!(got_glb, glb_bytes);

        let _ = fs::remove_dir_all(&base);
    }
}
