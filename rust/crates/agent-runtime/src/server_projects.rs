use std::path::PathBuf;

use axum::{
    extract::Query,
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::json;

use crate::project_engine::{
    create_version_checkpoint, default_projects_base_dir, discover_disk_projects,
    ensure_local_git_repo, inspect_version_diff, list_project_docs, list_version_history,
    merge_project_worktree_safe, rollback_to_version_safe, save_project_deliverable,
    scaffold_project, update_project_manifest_meta, write_project_doc, ScaffoldProjectRequest,
    UpdateProjectManifestRequest,
};
use crate::server::RuntimeAppState;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EnsureGitBody {
    root: String,
    #[serde(default)]
    initial_message: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CheckpointBody {
    root: String,
    #[serde(default)]
    message: Option<String>,
}

#[derive(Debug, Deserialize)]
struct HistoryQuery {
    root: String,
    #[serde(default = "default_history_limit")]
    limit: usize,
}

fn default_history_limit() -> usize {
    30
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct VersionDiffBody {
    root: String,
    #[serde(default)]
    commit_hash: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RollbackBody {
    root: String,
    target_hash: String,
}

#[derive(Debug, Deserialize)]
struct DocsListBody {
    root: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DocsWriteBody {
    root: String,
    rel_path: String,
    content: String,
    #[serde(default = "default_true")]
    auto_checkpoint: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SafeMergeBody {
    repo_dir: String,
    worktree_path: String,
    #[serde(default)]
    summary: Option<String>,
    #[serde(default = "default_true")]
    cleanup: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveDeliverableBody {
    root: String,
    filename: String,
    content: String,
    #[serde(default = "default_true")]
    auto_checkpoint: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiscoverQuery {
    #[serde(default)]
    base_dir: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateManifestBody {
    root: String,
    #[serde(flatten)]
    patch: UpdateProjectManifestRequest,
}

pub fn projects_routes() -> Router<RuntimeAppState> {
    Router::new()
        .route("/v1/projects/default-root", get(get_default_root))
        .route("/v1/projects/discover", get(get_discover_projects))
        .route("/v1/projects/manifest/update", post(post_update_manifest))
        .route("/v1/projects/ensure-git", post(post_ensure_git))
        .route("/v1/projects/scaffold", post(post_scaffold_project))
        .route("/v1/projects/version/checkpoint", post(post_checkpoint))
        .route("/v1/projects/version/history", get(get_history))
        .route("/v1/projects/version/diff", post(post_diff))
        .route("/v1/projects/version/rollback", post(post_rollback))
        .route("/v1/projects/docs/list", post(post_docs_list))
        .route("/v1/projects/docs/write", post(post_docs_write))
        .route("/v1/projects/deliverables/save", post(post_save_deliverable))
        .route("/v1/projects/worktree/merge-safe", post(post_safe_merge))
}

async fn get_default_root() -> impl IntoResponse {
    let dir = default_projects_base_dir();
    Json(json!({ "defaultRoot": dir.display().to_string() }))
}

async fn get_discover_projects(Query(q): Query<DiscoverQuery>) -> impl IntoResponse {
    let base_path = q
        .base_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    Json(discover_disk_projects(base_path.as_deref()))
}

async fn post_update_manifest(Json(body): Json<UpdateManifestBody>) -> impl IntoResponse {
    let root = PathBuf::from(body.root.trim());
    match update_project_manifest_meta(&root, body.patch) {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(err) => (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))),
    }
}

async fn post_ensure_git(Json(body): Json<EnsureGitBody>) -> impl IntoResponse {
    let root = PathBuf::from(body.root.trim());
    match ensure_local_git_repo(&root, body.initial_message.as_deref()) {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": err.to_string() })),
        ),
    }
}

async fn post_scaffold_project(Json(body): Json<ScaffoldProjectRequest>) -> impl IntoResponse {
    match scaffold_project(body) {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(err) => (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))),
    }
}

async fn post_checkpoint(Json(body): Json<CheckpointBody>) -> impl IntoResponse {
    let root = PathBuf::from(body.root.trim());
    match create_version_checkpoint(&root, body.message.as_deref()) {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": err.to_string() })),
        ),
    }
}

async fn get_history(Query(q): Query<HistoryQuery>) -> impl IntoResponse {
    let root = PathBuf::from(q.root.trim());
    match list_version_history(&root, q.limit) {
        Ok(entries) => (StatusCode::OK, Json(serde_json::to_value(entries).unwrap())),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": err.to_string() })),
        ),
    }
}

async fn post_diff(Json(body): Json<VersionDiffBody>) -> impl IntoResponse {
    let root = PathBuf::from(body.root.trim());
    match inspect_version_diff(&root, body.commit_hash.as_deref()) {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": err.to_string() })),
        ),
    }
}

async fn post_rollback(Json(body): Json<RollbackBody>) -> impl IntoResponse {
    let root = PathBuf::from(body.root.trim());
    match rollback_to_version_safe(&root, &body.target_hash) {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": err.to_string() })),
        ),
    }
}

async fn post_docs_list(Json(body): Json<DocsListBody>) -> impl IntoResponse {
    let root = PathBuf::from(body.root.trim());
    Json(list_project_docs(&root))
}

async fn post_docs_write(Json(body): Json<DocsWriteBody>) -> impl IntoResponse {
    let root = PathBuf::from(body.root.trim());
    match write_project_doc(&root, &body.rel_path, &body.content, body.auto_checkpoint) {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(err) => (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))),
    }
}

async fn post_save_deliverable(Json(body): Json<SaveDeliverableBody>) -> impl IntoResponse {
    let root = PathBuf::from(body.root.trim());
    match save_project_deliverable(&root, &body.filename, &body.content, body.auto_checkpoint) {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(err) => (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))),
    }
}

async fn post_safe_merge(Json(body): Json<SafeMergeBody>) -> impl IntoResponse {
    let repo_dir = PathBuf::from(body.repo_dir.trim());
    let worktree_path = PathBuf::from(body.worktree_path.trim());
    match merge_project_worktree_safe(
        &repo_dir,
        &worktree_path,
        body.summary.as_deref(),
        body.cleanup,
    ) {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": err.to_string() })),
        ),
    }
}
