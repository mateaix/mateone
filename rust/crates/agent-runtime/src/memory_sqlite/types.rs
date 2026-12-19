use std::collections::BTreeMap;
use serde::{Deserialize, Serialize};

pub const INDEX_SOFT_LIMIT_BYTES: usize = 4096;
pub const INDEX_HARD_LIMIT_BYTES: usize = 12288;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryEntryRecord {
    pub id: String,
    pub account_id: String,
    pub scope: String,
    pub scope_id: Option<String>,
    pub category: String,
    pub title: String,
    pub summary: String,
    pub content: String,
    pub tags_json: String,
    pub tags: Vec<String>,
    pub importance: i32,
    pub pinned: bool,
    pub source_session_id: Option<String>,
    pub access_count: i64,
    pub last_accessed_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryRecentSummary {
    pub id: String,
    pub scope: String,
    pub title: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateMemoryResponse {
    #[serde(flatten)]
    pub entry: MemoryEntryRecord,
    pub saved_recently: Vec<MemoryRecentSummary>,
    pub budget_warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScoredMemoryHit {
    pub entry: MemoryEntryRecord,
    pub score: f64,
    pub snippet: String,
    pub match_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryStats {
    pub engine: String,
    pub db_path: String,
    pub db_size_bytes: u64,
    pub journal_mode: String,
    pub fts_enabled: bool,
    pub total_entries: usize,
    pub edge_count: usize,
    pub by_scope: BTreeMap<String, usize>,
    pub index_bytes: usize,
    pub index_soft_limit_bytes: usize,
    pub index_hard_limit_bytes: usize,
    pub budget_status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryScopeInfo {
    pub scope: String,
    pub scope_id: Option<String>,
    pub label: String,
    pub count: usize,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryIndexSnapshot {
    pub markdown: String,
    pub bytes: usize,
    pub soft_limit_bytes: usize,
    pub hard_limit_bytes: usize,
    pub status: String,
    pub entry_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryEdgeRecord {
    pub id: String,
    pub source_id: String,
    pub target_id: String,
    pub relation: String,
    pub weight: f64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsolidationResult {
    pub scanned: usize,
    pub merged_removed: usize,
    pub remaining: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectScopeResolution {
    pub project_root: String,
    pub scope_id: String,
    pub is_git_repo: bool,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateMemoryInput {
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub scope_id: Option<String>,
    #[serde(default)]
    pub category: Option<String>,
    pub title: String,
    pub content: String,
    #[serde(default)]
    pub summary: Option<String>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
    #[serde(default)]
    pub tags_json: Option<String>,
    #[serde(default)]
    pub importance: Option<i32>,
    #[serde(default)]
    pub pinned: Option<bool>,
    #[serde(default)]
    pub source_session_id: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMemoryInput {
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub scope_id: Option<String>,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub content: Option<String>,
    #[serde(default)]
    pub summary: Option<String>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
    #[serde(default)]
    pub tags_json: Option<String>,
    #[serde(default)]
    pub importance: Option<i32>,
    #[serde(default)]
    pub pinned: Option<bool>,
    #[serde(default)]
    pub expected_updated_at: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkMemoryInput {
    pub source_id: String,
    pub target_id: String,
    #[serde(default)]
    pub relation: Option<String>,
    #[serde(default)]
    pub weight: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrgSyncResult {
    pub imported: usize,
    pub skipped_existing: usize,
    pub total_org: usize,
}

#[derive(Debug)]
pub enum MemoryOpError {
    BadRequest(String),
    NotFound(String),
    Conflict(Box<MemoryEntryRecord>),
    Internal(String),
}
