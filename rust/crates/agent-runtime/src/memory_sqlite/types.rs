use std::collections::BTreeMap;
use serde::{Deserialize, Serialize};

pub const INDEX_SOFT_LIMIT_BYTES: usize = 4096;
pub const INDEX_HARD_LIMIT_BYTES: usize = 12288;

fn default_entity_type() -> String {
    "note".to_string()
}

fn default_status() -> String {
    "active".to_string()
}

fn default_confidence() -> f64 {
    0.80
}

fn default_half_life_days() -> f64 {
    30.0
}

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
    #[serde(default = "default_entity_type")]
    pub entity_type: String,
    #[serde(default)]
    pub entity_ref: String,
    #[serde(default)]
    pub vault_path: String,
    #[serde(default = "default_status")]
    pub status: String,
    #[serde(default = "default_confidence")]
    pub confidence: f64,
    #[serde(default)]
    pub verified_count: i64,
    #[serde(default)]
    pub injected_count: i64,
    #[serde(default)]
    pub helped_count: i64,
    #[serde(default = "default_half_life_days")]
    pub half_life_days: f64,
    #[serde(default)]
    pub supersedes_id: Option<String>,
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
    #[serde(default)]
    pub vault_dir: String,
    #[serde(default)]
    pub vault_file_count: usize,
    #[serde(default)]
    pub pending_review_count: usize,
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
    #[serde(default)]
    pub entity_type: Option<String>,
    #[serde(default)]
    pub entity_ref: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub confidence: Option<f64>,
    #[serde(default)]
    pub half_life_days: Option<f64>,
    #[serde(default)]
    pub supersedes_id: Option<String>,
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
    #[serde(default)]
    pub entity_type: Option<String>,
    #[serde(default)]
    pub entity_ref: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub confidence: Option<f64>,
    #[serde(default)]
    pub half_life_days: Option<f64>,
    #[serde(default)]
    pub supersedes_id: Option<String>,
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

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultSyncReport {
    pub vault_dir: String,
    pub exported_files: usize,
    pub imported_files: usize,
    pub updated_from_vault: usize,
    pub wikilinks_synced: usize,
    pub ssh_entities_synced: usize,
    pub db_entities_synced: usize,
    pub auto_evolved: usize,
    pub dlp_redactions: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultGraphNode {
    pub id: String,
    pub title: String,
    pub entity_type: String,
    pub entity_ref: String,
    pub scope: String,
    pub status: String,
    pub vault_path: String,
    pub pinned: bool,
    pub confidence: f64,
    pub verified_count: i64,
    pub actr_activation: f64,
    pub beta_utility: f64,
    pub ppr_score: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultGraphResponse {
    pub nodes: Vec<VaultGraphNode>,
    pub edges: Vec<MemoryEdgeRecord>,
    pub seed_id: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HybridRetrieveInput {
    pub query: String,
    #[serde(default)]
    pub seed_ids: Vec<String>,
    #[serde(default)]
    pub entity_refs: Vec<String>,
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub scope_id: Option<String>,
    #[serde(default)]
    pub budget_bytes: Option<usize>,
    #[serde(default)]
    pub mmr_lambda: Option<f64>,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HybridRetrieveHit {
    pub entry: MemoryEntryRecord,
    pub bm25_score: f64,
    pub semantic_score: f64,
    pub ppr_score: f64,
    pub actr_activation: f64,
    pub beta_utility: f64,
    pub total_score: f64,
    pub tier: String,
    pub estimated_bytes: usize,
    pub snippet: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HybridRetrieveResponse {
    pub hits: Vec<HybridRetrieveHit>,
    pub packed_l1_count: usize,
    pub packed_l0_count: usize,
    pub dropped_count: usize,
    pub used_bytes: usize,
    pub budget_bytes: usize,
    pub context_markdown: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryFeedbackInput {
    pub outcome: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvolveEntityInput {
    pub entity_type: String,
    pub entity_ref: String,
    pub title: String,
    #[serde(default)]
    pub summary: Option<String>,
    pub content: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub scope_id: Option<String>,
    #[serde(default)]
    pub risk_level: Option<String>,
    #[serde(default)]
    pub low_risk_updates: BTreeMap<String, String>,
    #[serde(default)]
    pub source_session_id: Option<String>,
    #[serde(default)]
    pub linked_entities: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvolveEntityResult {
    pub action: String,
    pub entry: MemoryEntryRecord,
    pub target_id: Option<String>,
    pub dlp_redactions: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveEvolutionInput {
    pub action: String,
}

#[derive(Debug)]
pub enum MemoryOpError {
    BadRequest(String),
    NotFound(String),
    Conflict(Box<MemoryEntryRecord>),
    Internal(String),
}
