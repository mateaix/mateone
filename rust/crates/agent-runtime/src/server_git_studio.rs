use axum::{
    extract::Query,
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use mateone_git_studio::{
    apply_hunk_action, checkout_branch, checkout_pr_branch, cherry_pick, comment_pull_request,
    commit_changes, create_pull_request, detect_pr_context, discard_files, fetch_remote,
    list_branches_and_tags_filtered, list_directory, list_file_index_filtered, list_project_tree,
    list_pull_requests,
    list_stashes, merge_pull_request, pull_changes, push_changes, read_code_file, read_commit_detail,
    read_commit_graph, read_diff, read_file_blame, read_pr_detail, read_status, resolve_pr_by_url,
    revert_commit, save_code_file, search_project_code_advanced, search_project_files_fuzzy,
    search_project_symbols, stage_all, stage_files, stash_apply_or_pop,
    stash_drop, stash_push, unstage_all, unstage_files, AdvancedSearchRequest, CheckoutPrRequest,
    CommentPrRequest, CommitLogQuery, CreatePrRequest, DiffRequest, GitStudioError,
    HunkActionRequest, MergePrRequest,
};
use serde::Deserialize;
use serde_json::json;

use crate::server::RuntimeAppState;

fn map_err(err: GitStudioError) -> (StatusCode, Json<serde_json::Value>) {
    let code = StatusCode::from_u16(err.status_code_u16())
        .unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    (code, Json(json!({ "error": err.to_string() })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RootQuery {
    pub root: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitDetailQuery {
    pub root: String,
    pub oid: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PathsRequest {
    pub root: String,
    #[serde(default)]
    pub paths: Vec<String>,
    #[serde(default)]
    pub all: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscardRequest {
    pub root: String,
    pub paths: Vec<String>,
    #[serde(default)]
    pub untracked: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitRequest {
    pub root: String,
    pub message: String,
    #[serde(default)]
    pub amend: bool,
    #[serde(default)]
    pub stage_all: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PushRequest {
    pub root: String,
    #[serde(default)]
    pub remote: Option<String>,
    #[serde(default)]
    pub branch: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequest {
    pub root: String,
    #[serde(default)]
    pub rebase: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchRequest {
    pub root: String,
    #[serde(default)]
    pub remote: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StashPushRequest {
    pub root: String,
    #[serde(default)]
    pub message: Option<String>,
    #[serde(default)]
    pub include_untracked: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StashApplyRequest {
    pub root: String,
    pub index: usize,
    #[serde(default)]
    pub pop: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StashDropRequest {
    pub root: String,
    pub index: usize,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckoutRequest {
    pub root: String,
    pub target: String,
    #[serde(default)]
    pub create: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OidActionRequest {
    pub root: String,
    pub oid: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadFileQuery {
    pub root: String,
    pub path: String,
    #[serde(default)]
    pub blame: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirQuery {
    pub root: String,
    #[serde(default)]
    pub rel: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlameQuery {
    pub root: String,
    pub path: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveFileRequest {
    pub root: String,
    pub path: String,
    pub content: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchQuery {
    pub root: String,
    pub query: String,
    #[serde(default)]
    pub case_sensitive: bool,
    #[serde(default)]
    pub whole_word: bool,
    #[serde(default, alias = "regex")]
    pub is_regex: bool,
    #[serde(default)]
    pub include_glob: Option<String>,
    #[serde(default)]
    pub exclude_glob: Option<String>,
    #[serde(default)]
    pub dir: Option<String>,
    #[serde(default)]
    pub context_lines: usize,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FuzzyFilesQuery {
    pub root: String,
    #[serde(default)]
    pub q: String,
    #[serde(default)]
    pub include_glob: Option<String>,
    #[serde(default)]
    pub exclude_glob: Option<String>,
    #[serde(default)]
    pub dir: Option<String>,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SymbolsQuery {
    pub root: String,
    #[serde(default)]
    pub q: String,
    #[serde(default)]
    pub dir: Option<String>,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrListQuery {
    pub root: String,
    #[serde(default)]
    pub state: Option<String>,
    #[serde(default)]
    pub remote: Option<String>,
    #[serde(default)]
    pub refresh: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrDetailQuery {
    pub root: String,
    #[serde(default)]
    pub number: u64,
    #[serde(default)]
    pub remote: Option<String>,
    #[serde(default)]
    pub url: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrResolveUrlQuery {
    pub url: String,
}

async fn get_status(Query(q): Query<RootQuery>) -> impl IntoResponse {
    match read_status(&q.root).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchesQuery {
    pub root: String,
    #[serde(default)]
    pub local_only: bool,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilesIndexQuery {
    pub root: String,
    #[serde(default)]
    pub q: Option<String>,
    #[serde(default)]
    pub limit: Option<usize>,
}

async fn get_branches(Query(q): Query<BranchesQuery>) -> impl IntoResponse {
    let cap = q.limit.unwrap_or(60).clamp(1, 300);
    match list_branches_and_tags_filtered(&q.root, q.local_only, cap, cap).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_log(Json(req): Json<CommitLogQuery>) -> impl IntoResponse {
    match read_commit_graph(&req).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn get_commit_detail(Query(q): Query<CommitDetailQuery>) -> impl IntoResponse {
    match read_commit_detail(&q.root, &q.oid).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_diff(Json(req): Json<DiffRequest>) -> impl IntoResponse {
    match read_diff(&req).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_stage(Json(req): Json<PathsRequest>) -> impl IntoResponse {
    let result = if req.all {
        stage_all(&req.root).await
    } else {
        stage_files(&req.root, &req.paths).await
    };
    match result {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_unstage(Json(req): Json<PathsRequest>) -> impl IntoResponse {
    let result = if req.all {
        unstage_all(&req.root).await
    } else {
        unstage_files(&req.root, &req.paths).await
    };
    match result {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_hunk(Json(req): Json<HunkActionRequest>) -> impl IntoResponse {
    match apply_hunk_action(&req).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_discard(Json(req): Json<DiscardRequest>) -> impl IntoResponse {
    match discard_files(&req.root, &req.paths, req.untracked).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_commit(Json(req): Json<CommitRequest>) -> impl IntoResponse {
    match commit_changes(&req.root, &req.message, req.amend, req.stage_all).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_push(Json(req): Json<PushRequest>) -> impl IntoResponse {
    match push_changes(&req.root, req.remote.as_deref(), req.branch.as_deref()).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_pull(Json(req): Json<PullRequest>) -> impl IntoResponse {
    match pull_changes(&req.root, req.rebase).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_fetch(Json(req): Json<FetchRequest>) -> impl IntoResponse {
    match fetch_remote(&req.root, req.remote.as_deref()).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn get_stashes(Query(q): Query<RootQuery>) -> impl IntoResponse {
    match list_stashes(&q.root).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_stash_push(Json(req): Json<StashPushRequest>) -> impl IntoResponse {
    match stash_push(&req.root, req.message.as_deref(), req.include_untracked).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_stash_apply(Json(req): Json<StashApplyRequest>) -> impl IntoResponse {
    match stash_apply_or_pop(&req.root, req.index, req.pop).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_stash_drop(Json(req): Json<StashDropRequest>) -> impl IntoResponse {
    match stash_drop(&req.root, req.index).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_checkout(Json(req): Json<CheckoutRequest>) -> impl IntoResponse {
    match checkout_branch(&req.root, &req.target, req.create).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_cherry_pick(Json(req): Json<OidActionRequest>) -> impl IntoResponse {
    match cherry_pick(&req.root, &req.oid).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_revert(Json(req): Json<OidActionRequest>) -> impl IntoResponse {
    match revert_commit(&req.root, &req.oid).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn get_tree(Query(q): Query<RootQuery>) -> impl IntoResponse {
    match list_project_tree(&q.root).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn get_dir(Query(q): Query<DirQuery>) -> impl IntoResponse {
    match list_directory(&q.root, q.rel.as_deref()).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn get_files_index(Query(q): Query<FilesIndexQuery>) -> impl IntoResponse {
    match list_file_index_filtered(&q.root, q.q.as_deref(), q.limit).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn get_blame(Query(q): Query<BlameQuery>) -> impl IntoResponse {
    match read_file_blame(&q.root, &q.path).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn get_file(Query(q): Query<ReadFileQuery>) -> impl IntoResponse {
    match read_code_file(&q.root, &q.path, q.blame).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_file_save(Json(req): Json<SaveFileRequest>) -> impl IntoResponse {
    match save_code_file(&req.root, &req.path, &req.content).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn get_search(Query(q): Query<SearchQuery>) -> impl IntoResponse {
    let req = AdvancedSearchRequest {
        root: q.root,
        query: q.query,
        case_sensitive: q.case_sensitive,
        whole_word: q.whole_word,
        is_regex: q.is_regex,
        include_glob: q.include_glob,
        exclude_glob: q.exclude_glob,
        dir_scope: q.dir,
        context_lines: q.context_lines,
        limit: q.limit,
    };
    match search_project_code_advanced(&req).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn get_search_files(Query(q): Query<FuzzyFilesQuery>) -> impl IntoResponse {
    match search_project_files_fuzzy(
        &q.root,
        &q.q,
        q.include_glob.as_deref(),
        q.exclude_glob.as_deref(),
        q.dir.as_deref(),
        q.limit,
    )
    .await
    {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn get_search_symbols(Query(q): Query<SymbolsQuery>) -> impl IntoResponse {
    match search_project_symbols(&q.root, &q.q, q.dir.as_deref(), q.limit).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn get_pr_context(Query(q): Query<RootQuery>) -> impl IntoResponse {
    match detect_pr_context(&q.root).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn get_pr_list(Query(q): Query<PrListQuery>) -> impl IntoResponse {
    match list_pull_requests(&q.root, q.state.as_deref(), q.remote.as_deref(), q.refresh).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn get_pr_detail(Query(q): Query<PrDetailQuery>) -> impl IntoResponse {
    match read_pr_detail(&q.root, q.number, q.remote.as_deref(), q.url.as_deref()).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn get_pr_resolve_url(Query(q): Query<PrResolveUrlQuery>) -> impl IntoResponse {
    match resolve_pr_by_url(&q.url).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_pr_create(Json(req): Json<CreatePrRequest>) -> impl IntoResponse {
    match create_pull_request(&req).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_pr_merge(Json(req): Json<MergePrRequest>) -> impl IntoResponse {
    match merge_pull_request(&req).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_pr_comment(Json(req): Json<CommentPrRequest>) -> impl IntoResponse {
    match comment_pull_request(&req).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

async fn post_pr_checkout(Json(req): Json<CheckoutPrRequest>) -> impl IntoResponse {
    match checkout_pr_branch(&req).await {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap_or_default())),
        Err(e) => map_err(e),
    }
}

pub fn git_studio_routes() -> Router<RuntimeAppState> {
    Router::new()
        .route("/v1/git-studio/status", get(get_status))
        .route("/v1/git-studio/branches", get(get_branches))
        .route("/v1/git-studio/log", post(post_log))
        .route("/v1/git-studio/commit-detail", get(get_commit_detail))
        .route("/v1/git-studio/diff", post(post_diff))
        .route("/v1/git-studio/stage", post(post_stage))
        .route("/v1/git-studio/unstage", post(post_unstage))
        .route("/v1/git-studio/hunk", post(post_hunk))
        .route("/v1/git-studio/discard", post(post_discard))
        .route("/v1/git-studio/commit", post(post_commit))
        .route("/v1/git-studio/push", post(post_push))
        .route("/v1/git-studio/pull", post(post_pull))
        .route("/v1/git-studio/fetch", post(post_fetch))
        .route("/v1/git-studio/stashes", get(get_stashes))
        .route("/v1/git-studio/stash/push", post(post_stash_push))
        .route("/v1/git-studio/stash/apply", post(post_stash_apply))
        .route("/v1/git-studio/stash/drop", post(post_stash_drop))
        .route("/v1/git-studio/checkout", post(post_checkout))
        .route("/v1/git-studio/cherry-pick", post(post_cherry_pick))
        .route("/v1/git-studio/revert", post(post_revert))
        .route("/v1/git-studio/tree", get(get_tree))
        .route("/v1/git-studio/dir", get(get_dir))
        .route("/v1/git-studio/files-index", get(get_files_index))
        .route("/v1/git-studio/file", get(get_file))
        .route("/v1/git-studio/blame", get(get_blame))
        .route("/v1/git-studio/file/save", post(post_file_save))
        .route("/v1/git-studio/search", get(get_search))
        .route("/v1/git-studio/search-files", get(get_search_files))
        .route("/v1/git-studio/search-symbols", get(get_search_symbols))
        .route("/v1/git-studio/pr/context", get(get_pr_context))
        .route("/v1/git-studio/pr/list", get(get_pr_list))
        .route("/v1/git-studio/pr/detail", get(get_pr_detail))
        .route("/v1/git-studio/pr/resolve-url", get(get_pr_resolve_url))
        .route("/v1/git-studio/pr/create", post(post_pr_create))
        .route("/v1/git-studio/pr/merge", post(post_pr_merge))
        .route("/v1/git-studio/pr/comment", post(post_pr_comment))
        .route("/v1/git-studio/pr/checkout", post(post_pr_checkout))
}
