use serde::{Deserialize, Serialize};
use thiserror::Error;

pub const MAX_DIFF_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_MULTI_FILE_DIFF_BYTES: usize = 512 * 1024;
pub const MAX_MULTI_FILE_DIFF_FILES: usize = 25;
pub const MAX_MULTI_FILE_DIFF_LINES: usize = 2_000;
pub const MAX_FILE_DIFF_LINES: usize = 4_000;
pub const MAX_CODE_FILE_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_TREE_ENTRIES: usize = 8_000;
pub const MAX_INDEX_FILES: usize = 100_000;
pub const MAX_SEARCH_MATCHES: usize = 400;
pub const MAX_LOG_LIMIT: usize = 500;

#[derive(Debug, Error)]
pub enum GitStudioError {
    #[error("invalid path: {0}")]
    InvalidPath(String),
    #[error("path forbidden: {0}")]
    Forbidden(String),
    #[error("not a directory: {0}")]
    NotADirectory(String),
    #[error("not a git repository: {0}")]
    NotAGitRepo(String),
    #[error("invalid input: {0}")]
    InvalidInput(String),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("git command timed out: {0}")]
    Timeout(String),
    #[error("git command failed: {0}")]
    GitFailed(String),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

impl GitStudioError {
    pub fn status_code_u16(&self) -> u16 {
        match self {
            Self::InvalidPath(_) | Self::InvalidInput(_) | Self::NotADirectory(_) => 400,
            Self::Forbidden(_) => 403,
            Self::NotFound(_) => 404,
            Self::NotAGitRepo(_) => 409,
            Self::Timeout(_) => 504,
            Self::GitFailed(_) | Self::Io(_) => 500,
        }
    }
}

pub type Result<T> = std::result::Result<T, GitStudioError>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FileChangeKind {
    Modified,
    Added,
    Deleted,
    Renamed,
    Copied,
    Untracked,
    Conflicted,
    TypeChanged,
}

impl FileChangeKind {
    pub fn from_xy_char(c: char) -> Self {
        match c {
            'A' => Self::Added,
            'D' => Self::Deleted,
            'R' => Self::Renamed,
            'C' => Self::Copied,
            'U' => Self::Conflicted,
            'T' => Self::TypeChanged,
            '?' => Self::Untracked,
            _ => Self::Modified,
        }
    }

    pub fn short_code(&self) -> &'static str {
        match self {
            Self::Modified => "M",
            Self::Added => "A",
            Self::Deleted => "D",
            Self::Renamed => "R",
            Self::Copied => "C",
            Self::Untracked => "?",
            Self::Conflicted => "U",
            Self::TypeChanged => "T",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusFileEntry {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub old_path: Option<String>,
    pub kind: FileChangeKind,
    pub index_status: String,
    pub worktree_status: String,
    pub staged: bool,
    pub unstaged: bool,
    pub conflicted: bool,
    pub untracked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatusResponse {
    pub root_path: String,
    pub is_git_repo: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repo_root: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub head_oid: Option<String>,
    pub detached: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub in_progress_op: Option<String>,
    pub staged: Vec<StatusFileEntry>,
    pub unstaged: Vec<StatusFileEntry>,
    pub untracked: Vec<StatusFileEntry>,
    pub conflicted: Vec<StatusFileEntry>,
    pub total_changes: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchEntry {
    pub name: String,
    pub full_ref: String,
    pub oid: String,
    pub is_remote: bool,
    pub is_current: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub upstream: Option<String>,
    pub track: String,
    pub subject: String,
    pub author_date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagEntry {
    pub name: String,
    pub oid: String,
    pub subject: String,
    pub date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchesResponse {
    pub repo_root: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_branch: Option<String>,
    pub local_branches: Vec<BranchEntry>,
    pub remote_branches: Vec<BranchEntry>,
    pub tags: Vec<TagEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RefBadge {
    pub name: String,
    pub kind: String, // "head" | "branch" | "remote" | "tag"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphEdge {
    pub from_lane: usize,
    pub to_lane: usize,
    pub color_idx: u8,
    /// "top" (entering from previous row), "bottom" (leaving to next row), "pass" (passing through row)
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitGraphItem {
    pub oid: String,
    pub short_oid: String,
    pub parents: Vec<String>,
    pub author_name: String,
    pub author_email: String,
    pub author_date: String,
    pub subject: String,
    pub refs: Vec<RefBadge>,
    pub lane: usize,
    pub color_idx: u8,
    pub edges: Vec<GraphEdge>,
    pub is_merge: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitLogQuery {
    pub root: String,
    #[serde(default)]
    pub branch: Option<String>,
    #[serde(default)]
    pub all_refs: bool,
    #[serde(default)]
    pub author: Option<String>,
    #[serde(default)]
    pub query: Option<String>,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub limit: Option<usize>,
    #[serde(default)]
    pub skip: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitLogResponse {
    pub repo_root: String,
    pub commits: Vec<CommitGraphItem>,
    pub max_lanes: usize,
    pub has_more: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitChangedFile {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub old_path: Option<String>,
    pub kind: FileChangeKind,
    pub additions: u32,
    pub deletions: u32,
    pub binary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitDetailResponse {
    pub repo_root: String,
    pub oid: String,
    pub short_oid: String,
    pub parents: Vec<String>,
    pub author_name: String,
    pub author_email: String,
    pub author_date: String,
    pub committer_name: String,
    pub committer_date: String,
    pub subject: String,
    pub body: String,
    pub refs: Vec<RefBadge>,
    pub files: Vec<CommitChangedFile>,
    pub total_additions: u32,
    pub total_deletions: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffRequest {
    pub root: String,
    /// "unstaged" | "staged" | "untracked" | "commit" | "branch"
    pub scope: String,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub oid: Option<String>,
    #[serde(default)]
    pub base: Option<String>,
    #[serde(default)]
    pub head: Option<String>,
    #[serde(default)]
    pub context_lines: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WordSpan {
    pub text: String,
    pub changed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    /// "context" | "add" | "del" | "meta"
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub old_line: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub new_line: Option<u32>,
    pub text: String,
    #[serde(skip_serializing_if = "Vec::is_empty", default)]
    pub spans: Vec<WordSpan>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SideBySideCell {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_no: Option<u32>,
    /// "context" | "add" | "del" | "empty"
    pub kind: String,
    pub text: String,
    #[serde(skip_serializing_if = "Vec::is_empty", default)]
    pub spans: Vec<WordSpan>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SideBySideRow {
    pub left: SideBySideCell,
    pub right: SideBySideCell,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffHunk {
    pub index: usize,
    pub header: String,
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    pub lines: Vec<DiffLine>,
    pub rows: Vec<SideBySideRow>,
    /// Raw unified hunk patch body for single-hunk `git apply`.
    pub raw_patch: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDiff {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub old_path: Option<String>,
    pub kind: FileChangeKind,
    pub additions: u32,
    pub deletions: u32,
    pub binary: bool,
    pub truncated: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_header: Option<String>,
    pub hunks: Vec<DiffHunk>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffResponse {
    pub repo_root: String,
    pub scope: String,
    pub files: Vec<FileDiff>,
    pub total_additions: u32,
    pub total_deletions: u32,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HunkActionRequest {
    pub root: String,
    pub path: String,
    /// "stage" | "unstage" | "discard"
    pub action: String,
    pub file_header: String,
    pub raw_patch: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitOpResult {
    pub ok: bool,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub oid: Option<String>,
    #[serde(default)]
    pub output: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileTreeNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub git_status: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<FileTreeNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTreeResponse {
    pub root_path: String,
    pub is_git_repo: bool,
    pub total_files: usize,
    pub truncated: bool,
    pub nodes: Vec<FileTreeNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryItem {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    pub ignored: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub git_status: Option<String>,
    /// When single-child non-ignored folders are compacted (e.g. `crates/taiyi-mobile-core`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub compact_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub compact_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryListingResponse {
    pub root_path: String,
    pub rel_path: String,
    pub is_git_repo: bool,
    pub entries: Vec<DirEntryItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileIndexResponse {
    pub root_path: String,
    pub is_git_repo: bool,
    pub files: Vec<String>,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileBlameResponse {
    pub root_path: String,
    pub path: String,
    #[serde(default)]
    pub blame: Vec<BlameLine>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blame_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlameLine {
    pub line: u32,
    pub oid: String,
    pub short_oid: String,
    pub author: String,
    pub author_time: i64,
    pub summary: String,
    pub is_uncommitted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeFileResponse {
    pub root_path: String,
    pub path: String,
    pub size_bytes: u64,
    pub line_count: usize,
    pub binary: bool,
    pub truncated: bool,
    pub readonly: bool,
    pub content: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub git_status: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub blame: Vec<BlameLine>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blame_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCodeFileResponse {
    pub root_path: String,
    pub path: String,
    pub bytes_written: usize,
    pub line_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchMatchItem {
    pub path: String,
    pub line: u32,
    pub column: u32,
    #[serde(default)]
    pub match_len: u32,
    pub preview: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub before_lines: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub after_lines: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchCodeResponse {
    pub root_path: String,
    pub query: String,
    pub matches: Vec<SearchMatchItem>,
    pub truncated: bool,
    #[serde(default)]
    pub total_files_matched: usize,
    #[serde(default)]
    pub scanned_files: usize,
    #[serde(default)]
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdvancedSearchRequest {
    pub root: String,
    pub query: String,
    #[serde(default)]
    pub case_sensitive: bool,
    #[serde(default)]
    pub whole_word: bool,
    #[serde(default)]
    pub is_regex: bool,
    #[serde(default)]
    pub include_glob: Option<String>,
    #[serde(default)]
    pub exclude_glob: Option<String>,
    #[serde(default)]
    pub dir_scope: Option<String>,
    #[serde(default)]
    pub context_lines: usize,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FuzzyFileItem {
    pub path: String,
    pub score: i32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub match_indices: Vec<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FuzzyFileSearchResponse {
    pub root_path: String,
    pub query: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parsed_line: Option<u32>,
    pub files: Vec<FuzzyFileItem>,
    pub total_indexed: usize,
    pub truncated: bool,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSymbolItem {
    pub name: String,
    pub kind: String,
    pub path: String,
    pub line: u32,
    pub signature: String,
    pub score: i32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub match_indices: Vec<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSymbolSearchResponse {
    pub root_path: String,
    pub query: String,
    pub symbols: Vec<WorkspaceSymbolItem>,
    pub total_symbols: usize,
    pub truncated: bool,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StashEntry {
    pub index: usize,
    pub selector: String,
    pub oid: String,
    pub message: String,
    pub date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StashListResponse {
    pub repo_root: String,
    pub stashes: Vec<StashEntry>,
}

// ---------------------------------------------------------------------------
// Pull Request / Merge Request Workbench Types
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PrProvider {
    Github,
    Gitlab,
    Gitee,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PrStateKind {
    Open,
    Draft,
    Merged,
    Closed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PrCheckState {
    Passed,
    Failed,
    Running,
    Queued,
    Cancelled,
    TimedOut,
    Skipped,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PrApprovalState {
    Approved,
    ChangesRequested,
    ReviewRequired,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrRemoteInfo {
    pub name: String,
    pub provider: PrProvider,
    pub host: String,
    pub owner: String,
    pub repo: String,
    pub web_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrContextResponse {
    pub repo_root: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_branch: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_base: Option<String>,
    pub ahead_of_base: u32,
    pub behind_base: u32,
    pub remotes: Vec<PrRemoteInfo>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub primary_remote: Option<PrRemoteInfo>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub compare_url: Option<String>,
    pub authenticated: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auth_provider: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auth_hint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrCheckItem {
    pub id: String,
    pub name: String,
    pub state: PrCheckState,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub completed_at: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrChecksSummary {
    pub total: u32,
    pub passed: u32,
    pub failed: u32,
    pub pending: u32,
    pub skipped: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrReviewerVerdict {
    pub login: String,
    /// "approved" | "changesRequested" | "commented"
    pub verdict: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub submitted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrCommentItem {
    pub id: String,
    pub author: String,
    pub body: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
    pub created_at: String,
    pub is_review_comment: bool,
    pub resolved: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrChangedFile {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub old_path: Option<String>,
    pub kind: FileChangeKind,
    pub additions: u32,
    pub deletions: u32,
    pub binary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrSummaryItem {
    pub number: u64,
    pub title: String,
    pub state: PrStateKind,
    pub author: String,
    pub head_branch: String,
    pub base_branch: String,
    pub url: String,
    pub created_at: String,
    pub updated_at: String,
    pub draft: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mergeable: Option<bool>,
    pub conflicts: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub additions: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deletions: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub changed_files: Option<u32>,
    pub comments_count: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub checks: Option<PrChecksSummary>,
    pub is_current_branch: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrListResponse {
    pub repo_root: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remote: Option<PrRemoteInfo>,
    pub authenticated: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auth_hint: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_branch: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_branch_pr: Option<PrSummaryItem>,
    pub prs: Vec<PrSummaryItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrDetailResponse {
    pub pr: PrSummaryItem,
    pub body: String,
    pub checks: Vec<PrCheckItem>,
    pub checks_summary: PrChecksSummary,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub approval_state: Option<PrApprovalState>,
    pub reviewers: Vec<PrReviewerVerdict>,
    pub comments: Vec<PrCommentItem>,
    pub unresolved_comments: u32,
    pub files: Vec<PrChangedFile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatePrRequest {
    pub root: String,
    pub title: String,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub head: Option<String>,
    #[serde(default)]
    pub base: Option<String>,
    #[serde(default)]
    pub draft: bool,
    #[serde(default)]
    pub remote: Option<String>,
    #[serde(default)]
    pub push_first: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergePrRequest {
    pub root: String,
    pub number: u64,
    #[serde(default)]
    pub method: Option<String>,
    #[serde(default)]
    pub remote: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommentPrRequest {
    pub root: String,
    pub number: u64,
    pub body: String,
    #[serde(default)]
    pub remote: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckoutPrRequest {
    pub root: String,
    pub number: u64,
    #[serde(default)]
    pub remote: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvePrUrlResponse {
    pub ok: bool,
    pub provider: PrProvider,
    pub host: String,
    pub owner: String,
    pub repo: String,
    pub number: u64,
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<PrSummaryItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}
