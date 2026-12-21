use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::Json;
use serde::Deserialize;

use crate::file_browser::{
    create_directory_browser, stat_directory_browser, FileBrowserError,
};

#[derive(Debug, Deserialize)]
pub struct MkdirRequest {
    pub parent_path: String,
    pub name: String,
}

#[derive(Debug, Deserialize)]
pub struct StatPathRequest {
    pub path: String,
}

fn map_dir_error(err: FileBrowserError) -> (StatusCode, Json<serde_json::Value>) {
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

pub async fn files_mkdir(Json(req): Json<MkdirRequest>) -> impl IntoResponse {
    match create_directory_browser(&req.parent_path, &req.name) {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(err) => map_dir_error(err),
    }
}

pub async fn files_stat(Json(req): Json<StatPathRequest>) -> impl IntoResponse {
    match stat_directory_browser(&req.path) {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(err) => map_dir_error(err),
    }
}
