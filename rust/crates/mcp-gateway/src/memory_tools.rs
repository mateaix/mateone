use std::path::{Path, PathBuf};
use std::sync::Arc;

use chrono::Utc;
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
use serde_json::json;
use uuid::Uuid;

use crate::host::McpGatewayHost;
use crate::jsonrpc::{McpToolCallResult, McpToolDefinition};

#[derive(Debug, Clone)]
pub struct SaveMemoryInput {
    pub title: String,
    pub content: String,
    pub scope: Option<String>,
    pub scope_id: Option<String>,
    pub category: Option<String>,
    pub tags: Vec<String>,
    pub importance: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemorySaveResult {
    pub id: String,
    pub deduped: bool,
    pub scope: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemorySearchHit {
    pub id: String,
    pub scope: String,
    pub scope_id: String,
    pub category: String,
    pub title: String,
    pub summary: String,
    pub content: String,
    pub tags: Vec<String>,
    pub importance: i64,
    pub pinned: bool,
}

fn resolve_memory_db_path() -> PathBuf {
    for env_key in ["MATEONE_MEMORY_DB"] {
        if let Ok(explicit) = std::env::var(env_key) {
            let trimmed = explicit.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed);
            }
        }
    }
    for dir_key in ["MATEONE_DATA_DIR", "MATEONE_HOME"] {
        if let Ok(dir) = std::env::var(dir_key) {
            let trimmed = dir.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed).join("memory.db");
            }
        }
    }
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home).join(".mateone").join("memory.db")
}

fn fnv1a_hash_hex(text: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in text.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

fn derive_summary(content: &str) -> String {
    let first_line = content
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    truncate_chars(first_line, 180)
}

pub fn save_memory_entry(
    db_path: &Path,
    input: SaveMemoryInput,
) -> Result<MemorySaveResult, String> {
    let title = truncate_chars(input.title.trim(), 200);
    let content = truncate_chars(input.content.trim(), 8_000);
    if title.is_empty() {
        return Err("memory title cannot be empty".to_string());
    }
    if content.is_empty() {
        return Err("memory content cannot be empty".to_string());
    }
    let scope = match input
        .scope
        .as_deref()
        .map(|s| s.trim().to_ascii_lowercase())
        .as_deref()
    {
        Some("project") => "project".to_string(),
        Some("user") => "user".to_string(),
        _ => "global".to_string(),
    };
    let scope_id = input.scope_id.unwrap_or_default().trim().to_string();
    let category = {
        let c = input.category.unwrap_or_default().trim().to_string();
        if c.is_empty() {
            "general".to_string()
        } else {
            truncate_chars(&c, 48)
        }
    };
    let mut seen_tags = std::collections::HashSet::new();
    let tags: Vec<String> = input
        .tags
        .into_iter()
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty() && seen_tags.insert(t.to_lowercase()))
        .take(12)
        .collect();
    let importance = input.importance.unwrap_or(6).clamp(1, 10);

    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("failed to create memory db dir: {e}"))?;
    }
    let conn = Connection::open(db_path).map_err(|e| format!("failed to open memory db: {e}"))?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA busy_timeout = 5000;
         CREATE TABLE IF NOT EXISTS memory_entries (
            id TEXT PRIMARY KEY,
            account_id TEXT NOT NULL DEFAULT 'local',
            scope TEXT NOT NULL,
            scope_id TEXT NOT NULL DEFAULT '',
            category TEXT NOT NULL DEFAULT 'general',
            title TEXT NOT NULL,
            summary TEXT NOT NULL DEFAULT '',
            content TEXT NOT NULL,
            tags_json TEXT NOT NULL DEFAULT '[]',
            importance INTEGER NOT NULL DEFAULT 6,
            pinned INTEGER NOT NULL DEFAULT 0,
            source_session_id TEXT,
            access_count INTEGER NOT NULL DEFAULT 0,
            last_accessed_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            content_hash TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_memory_scope ON memory_entries(scope, scope_id);
         CREATE INDEX IF NOT EXISTS idx_memory_updated ON memory_entries(pinned DESC, updated_at DESC);
         CREATE INDEX IF NOT EXISTS idx_memory_hash ON memory_entries(content_hash);",
    )
    .map_err(|e| format!("failed to initialize memory schema: {e}"))?;

    // Guard FTS5 creation in case an environment ships SQLite without FTS5.
    let fts_ok = conn
        .execute_batch(
            "CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
                entry_id UNINDEXED,
                scope UNINDEXED,
                scope_id UNINDEXED,
                title,
                summary,
                content,
                tags_text,
                tokenize='porter unicode61'
            );",
        )
        .is_ok();

    let hash_source = format!(
        "{scope}\0{scope_id}\0{}\0{}",
        title.to_lowercase(),
        content.to_lowercase()
    );
    let content_hash = fnv1a_hash_hex(&hash_source);
    let now_ms = Utc::now().timestamp_millis();

    if let Some(existing_id) = conn
        .query_row(
            "SELECT id FROM memory_entries WHERE content_hash = ?1 LIMIT 1",
            params![content_hash],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|e| format!("failed to check duplicate memory: {e}"))?
    {
        conn.execute(
            "UPDATE memory_entries SET updated_at = ?1 WHERE id = ?2",
            params![now_ms, existing_id],
        )
        .map_err(|e| format!("failed to touch duplicate memory: {e}"))?;
        return Ok(MemorySaveResult {
            id: existing_id,
            deduped: true,
            scope,
            title,
        });
    }

    let id = format!("mem_{}", &Uuid::new_v4().simple().to_string()[..12]);
    let summary = derive_summary(&content);
    let tags_json = serde_json::to_string(&tags).unwrap_or_else(|_| "[]".to_string());
    conn.execute(
        "INSERT INTO memory_entries (
            id, account_id, scope, scope_id, category, title, summary, content,
            tags_json, importance, pinned, source_session_id, access_count,
            last_accessed_at, created_at, updated_at, content_hash
         ) VALUES (?1, 'local', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, NULL, 0, NULL, ?10, ?10, ?11)",
        params![
            id,
            scope,
            scope_id,
            category,
            title,
            summary,
            content,
            tags_json,
            importance,
            now_ms,
            content_hash
        ],
    )
    .map_err(|e| format!("failed to insert memory: {e}"))?;

    if fts_ok {
        let _ = conn.execute(
            "INSERT INTO memory_fts (entry_id, scope, scope_id, title, summary, content, tags_text)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![id, scope, scope_id, title, summary, content, tags.join(" ")],
        );
    }

    Ok(MemorySaveResult {
        id,
        deduped: false,
        scope,
        title,
    })
}

fn escape_like_pattern(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '\\' | '%' | '_' => {
                out.push('\\');
                out.push(ch);
            }
            _ => out.push(ch),
        }
    }
    out
}

fn truncate_chars(raw: &str, max_chars: usize) -> String {
    if raw.chars().count() > max_chars {
        let mut s: String = raw.chars().take(max_chars).collect();
        s.push('…');
        s
    } else {
        raw.to_string()
    }
}

pub fn search_memories_readonly(
    db_path: &std::path::Path,
    query: &str,
    scope: Option<&str>,
    limit: usize,
) -> Result<Vec<MemorySearchHit>, String> {
    if !db_path.exists() {
        return Ok(Vec::new());
    }
    let conn = Connection::open_with_flags(
        db_path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| format!("failed to open memory db: {e}"))?;

    let has_table: i64 = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='memory_entries')",
            [],
            |row| row.get(0),
        )
        .unwrap_or(0);
    if has_table == 0 {
        return Ok(Vec::new());
    }

    let trimmed_q = query.trim().to_lowercase();
    let scope_filter = scope.map(str::trim).filter(|s| !s.is_empty());
    let capped = limit.clamp(1, 20) as i64;
    let like_pat = format!("%{}%", escape_like_pattern(&trimmed_q));

    let sql = match (trimmed_q.is_empty(), scope_filter.is_some()) {
        (true, false) => {
            "SELECT id, scope, scope_id, category, title, summary, content, tags_json, importance, pinned \
             FROM memory_entries \
             ORDER BY pinned DESC, importance DESC, updated_at DESC \
             LIMIT ?1"
        }
        (true, true) => {
            "SELECT id, scope, scope_id, category, title, summary, content, tags_json, importance, pinned \
             FROM memory_entries \
             WHERE scope = ?1 \
             ORDER BY pinned DESC, importance DESC, updated_at DESC \
             LIMIT ?2"
        }
        (false, false) => {
            "SELECT id, scope, scope_id, category, title, summary, content, tags_json, importance, pinned \
             FROM memory_entries \
             WHERE LOWER(title) LIKE ?1 ESCAPE '\\' OR LOWER(summary) LIKE ?1 ESCAPE '\\' OR LOWER(content) LIKE ?1 ESCAPE '\\' OR LOWER(tags_json) LIKE ?1 ESCAPE '\\' \
             ORDER BY pinned DESC, importance DESC, updated_at DESC \
             LIMIT ?2"
        }
        (false, true) => {
            "SELECT id, scope, scope_id, category, title, summary, content, tags_json, importance, pinned \
             FROM memory_entries \
             WHERE scope = ?1 AND (LOWER(title) LIKE ?2 ESCAPE '\\' OR LOWER(summary) LIKE ?2 ESCAPE '\\' OR LOWER(content) LIKE ?2 ESCAPE '\\' OR LOWER(tags_json) LIKE ?2 ESCAPE '\\') \
             ORDER BY pinned DESC, importance DESC, updated_at DESC \
             LIMIT ?3"
        }
    };

    let mut stmt = conn
        .prepare(sql)
        .map_err(|e| format!("failed to prepare memory query: {e}"))?;

    let map_row = |row: &rusqlite::Row<'_>| -> rusqlite::Result<MemorySearchHit> {
        let raw_summary: String = row.get(5)?;
        let raw_content: String = row.get(6)?;
        let tags_json: String = row.get(7)?;
        let tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();
        Ok(MemorySearchHit {
            id: row.get(0)?,
            scope: row.get(1)?,
            scope_id: row.get(2)?,
            category: row.get(3)?,
            title: row.get(4)?,
            summary: truncate_chars(&raw_summary, 500),
            content: truncate_chars(&raw_content, 2000),
            tags,
            importance: row.get(8)?,
            pinned: row.get::<_, i64>(9)? != 0,
        })
    };

    let rows = match (trimmed_q.is_empty(), scope_filter) {
        (true, None) => stmt.query_map(params![capped], map_row),
        (true, Some(sc)) => stmt.query_map(params![sc, capped], map_row),
        (false, None) => stmt.query_map(params![like_pat, capped], map_row),
        (false, Some(sc)) => stmt.query_map(params![sc, like_pat, capped], map_row),
    }
    .map_err(|e| format!("failed to execute memory query: {e}"))?;

    let mut out = Vec::new();
    for item in rows {
        out.push(item.map_err(|e| format!("failed to read memory row: {e}"))?);
    }
    Ok(out)
}

pub fn install_memory_tools(host: &McpGatewayHost) {
    host.register_tool(
        McpToolDefinition {
            name: "memory_search".to_string(),
            description: "Search MateOne persistent local memories (read-only) by keyword and optional scope"
                .to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Keyword to match in title, summary, content, or tags" },
                    "scope": { "type": "string", "description": "Optional memory scope filter (e.g. global, project, user)" },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 20, "default": 5 }
                },
                "required": ["query"]
            }),
            server_id: Some("mateone-memory".to_string()),
        },
        Arc::new(|args| {
            let query = args.get("query").and_then(|v| v.as_str()).unwrap_or("");
            let scope = args.get("scope").and_then(|v| v.as_str());
            let limit = args
                .get("limit")
                .and_then(|v| v.as_u64())
                .map(|v| v as usize)
                .unwrap_or(5);
            let db_path = resolve_memory_db_path();
            match search_memories_readonly(&db_path, query, scope, limit) {
                Ok(entries) => {
                    let count = entries.len();
                    let text = if entries.is_empty() {
                        "No matching memories found.".to_string()
                    } else {
                        entries
                            .iter()
                            .map(|e| {
                                let preview = if !e.summary.trim().is_empty() {
                                    e.summary.trim()
                                } else {
                                    e.content.trim()
                                };
                                format!("- [{}] {}: {}", e.scope, e.title, truncate_chars(preview, 400))
                            })
                            .collect::<Vec<_>>()
                            .join("\n")
                    };
                    McpToolCallResult::text(
                        text,
                        Some(json!({ "count": count, "entries": entries })),
                    )
                }
                Err(err) => McpToolCallResult::error(err),
            }
        }),
    );

    host.register_tool(
        McpToolDefinition {
            name: "memory_save".to_string(),
            description: "Save a durable note, preference, or decision into MateOne local memory (deduplicated)"
                .to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "title": { "type": "string", "description": "Concise title for the memory" },
                    "content": { "type": "string", "description": "Memory content to remember" },
                    "scope": { "type": "string", "enum": ["global", "project", "user"], "default": "global" },
                    "scopeId": { "type": "string", "description": "Optional project scope id" },
                    "category": { "type": "string", "description": "Optional category (e.g. convention, decision, preference)" },
                    "tags": { "type": "array", "items": { "type": "string" } },
                    "importance": { "type": "integer", "minimum": 1, "maximum": 10, "default": 6 }
                },
                "required": ["title", "content"]
            }),
            server_id: Some("mateone-memory".to_string()),
        },
        Arc::new(|args| {
            let input = SaveMemoryInput {
                title: args.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                content: args.get("content").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                scope: args.get("scope").and_then(|v| v.as_str()).map(String::from),
                scope_id: args.get("scopeId").and_then(|v| v.as_str()).map(String::from),
                category: args.get("category").and_then(|v| v.as_str()).map(String::from),
                tags: args
                    .get("tags")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|x| x.as_str().map(String::from))
                            .collect()
                    })
                    .unwrap_or_default(),
                importance: args.get("importance").and_then(|v| v.as_i64()),
            };
            let db_path = resolve_memory_db_path();
            match save_memory_entry(&db_path, input) {
                Ok(res) => {
                    let msg = if res.deduped {
                        format!("Memory already exists (refreshed): [{}] {} ({})", res.scope, res.title, res.id)
                    } else {
                        format!("Saved memory: [{}] {} ({})", res.scope, res.title, res.id)
                    };
                    McpToolCallResult::text(msg, Some(serde_json::to_value(&res).unwrap_or(json!({}))))
                }
                Err(err) => McpToolCallResult::error(err),
            }
        }),
    );
}

pub const MEMORY_SERVER_ID: &str = "mateone-memory";
pub const MEMORY_MCP_TOOL_NAMES: &[&str] = &[
    "memory_search",
    "memory_save",
    "memory_evolve",
    "memory_feedback",
    "memory_vault_sync",
];

fn default_runtime_base_url() -> String {
    if let Ok(explicit) = std::env::var("MATEONE_RUNTIME_URL") {
        let trimmed = explicit.trim().trim_end_matches('/');
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    let port = std::env::var("MATEONE_RUNTIME_PORT")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "8082".to_string());
    format!("http://127.0.0.1:{port}")
}

/// Async MCP bridge connecting Codex CLI / Claude Code / MCP clients directly to
/// MateOne's Obsidian-compatible Knowledge Vault HTTP API (with offline SQLite fallback
/// for `memory_search` and `memory_save`).
pub struct MemoryMcpBridge {
    runtime_base_url: String,
    http: reqwest::Client,
}

impl Default for MemoryMcpBridge {
    fn default() -> Self {
        Self::new()
    }
}

impl MemoryMcpBridge {
    pub fn new() -> Self {
        Self::with_base_url(default_runtime_base_url())
    }

    pub fn with_base_url(base_url: impl Into<String>) -> Self {
        let runtime_base_url = base_url.into().trim().trim_end_matches('/').to_string();
        let http = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(10))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            runtime_base_url,
            http,
        }
    }

    pub fn handles_tool(name: &str) -> bool {
        MEMORY_MCP_TOOL_NAMES.contains(&name)
    }

    pub fn list_tools(&self) -> Vec<McpToolDefinition> {
        let sid = Some(MEMORY_SERVER_ID.to_string());
        vec![
            McpToolDefinition {
                name: "memory_search".to_string(),
                description: "Hybrid retrieve (BM25 + Semantic + PPR graph + ACT-R + MMR) from MateOne's Obsidian-compatible Knowledge Vault (~/.mateone/vault/), returning L1/L0 context within budget.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "query": { "type": "string", "description": "Search query, error code, host, table, or intent" },
                        "seedIds": { "type": "array", "items": { "type": "string" }, "description": "Optional PPR seed memory IDs" },
                        "entityRefs": { "type": "array", "items": { "type": "string" }, "description": "Optional entity aliases (e.g. ssh:prod-api-01, db:mateone-prod)" },
                        "scope": { "type": "string", "description": "Optional scope filter (organization, project, user, global)" },
                        "budgetBytes": { "type": "integer", "minimum": 1024, "maximum": 32768, "default": 8192 },
                        "mmrLambda": { "type": "number", "minimum": 0.2, "maximum": 1.0, "default": 0.7 },
                        "limit": { "type": "integer", "minimum": 1, "maximum": 20, "default": 8 }
                    },
                    "required": ["query"]
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "memory_save".to_string(),
                description: "Save a durable note, runbook, incident postmortem, or decision into MateOne's Knowledge Vault (~/.mateone/vault/) with DLP secret redaction and [[wikilink]] graph sync.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "title": { "type": "string" },
                        "content": { "type": "string", "description": "Markdown content; supports [[entity_ref]] wikilinks" },
                        "scope": { "type": "string", "enum": ["organization", "project", "user", "global"], "default": "project" },
                        "scopeId": { "type": "string" },
                        "category": { "type": "string" },
                        "entityType": { "type": "string", "enum": ["note", "ssh_host", "database", "repo_module", "api_service", "runbook", "incident", "episode"], "default": "note" },
                        "entityRef": { "type": "string", "description": "Optional logical alias such as ssh:prod-api-01 or db:prod-pg" },
                        "tags": { "type": "array", "items": { "type": "string" } },
                        "importance": { "type": "integer", "minimum": 1, "maximum": 10, "default": 6 },
                        "pinned": { "type": "boolean", "default": false }
                    },
                    "required": ["title", "content"]
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "memory_evolve".to_string(),
                description: "Create or evolve an entity archive (SSH host, DB connection, repo module, runbook, incident). Low-risk metadata auto-evolves in place (preserving manual notes); high-risk contradictions queue in inbox/ pending_review. Always DLP-scrubbed.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "entityType": { "type": "string", "enum": ["ssh_host", "database", "repo_module", "api_service", "runbook", "incident", "note"] },
                        "entityRef": { "type": "string", "description": "Stable logical alias, e.g. ssh:prod-api-01 or db:prod-pg" },
                        "title": { "type": "string" },
                        "summary": { "type": "string" },
                        "content": { "type": "string" },
                        "tags": { "type": "array", "items": { "type": "string" } },
                        "scope": { "type": "string", "default": "project" },
                        "scopeId": { "type": "string" },
                        "riskLevel": { "type": "string", "enum": ["low", "high"], "default": "low" },
                        "lowRiskUpdates": { "type": "object", "additionalProperties": { "type": "string" } },
                        "linkedEntities": { "type": "array", "items": { "type": "string" } }
                    },
                    "required": ["entityType", "entityRef", "title", "content"]
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "memory_feedback".to_string(),
                description: "Record recall utility feedback (verified/helped/injected/dismissed) on a Vault memory ID so ACT-R decay and Beta utility sharpen future recall.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "id": { "type": "string", "description": "Target memory ID" },
                        "outcome": { "type": "string", "enum": ["verified", "helped", "injected", "dismissed"] }
                    },
                    "required": ["id", "outcome"]
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "memory_vault_sync".to_string(),
                description: "Bidirectionally sync ~/.mateone/vault/ Markdown files, rebuild [[wikilink]] edges, and optionally pull non-secret SSH/DB entity metadata.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "includeEntities": { "type": "boolean", "default": true }
                    }
                }),
                server_id: sid,
            },
        ]
    }

    async fn post_json(&self, path: &str, payload: &serde_json::Value) -> Result<serde_json::Value, String> {
        let url = format!("{}{}", self.runtime_base_url, path);
        let mut req = self.http.post(&url).json(payload);
        if let Some(tok) = mateone_core::http_security::configured_local_token() {
            req = req.bearer_auth(tok);
        }
        let resp = req.send().await.map_err(|e| format!("runtime request failed ({path}): {e}"))?;
        let status = resp.status();
        let text = resp.text().await.map_err(|e| format!("read response ({path}): {e}"))?;
        let json_val: serde_json::Value = serde_json::from_str(&text)
            .unwrap_or_else(|_| json!({ "raw": text }));
        if !status.is_success() {
            return Err(format!("runtime HTTP {status} on {path}: {json_val}"));
        }
        Ok(json_val)
    }

    pub async fn call_tool(&self, name: &str, args: serde_json::Value) -> Option<McpToolCallResult> {
        if !Self::handles_tool(name) {
            return None;
        }
        let res = match name {
            "memory_search" => {
                let query = args.get("query").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let payload = json!({
                    "query": query,
                    "seedIds": args.get("seedIds").cloned().unwrap_or_else(|| json!([])),
                    "entityRefs": args.get("entityRefs").cloned().unwrap_or_else(|| json!([])),
                    "scope": args.get("scope").cloned().unwrap_or(serde_json::Value::Null),
                    "budgetBytes": args.get("budgetBytes").and_then(|v| v.as_u64()).unwrap_or(8192),
                    "mmrLambda": args.get("mmrLambda").and_then(|v| v.as_f64()).unwrap_or(0.70),
                    "limit": args.get("limit").and_then(|v| v.as_u64()).unwrap_or(8),
                });
                match self.post_json("/v1/memory/retrieve", &payload).await {
                    Ok(val) => {
                        let md = val.get("contextMarkdown").and_then(|v| v.as_str()).unwrap_or("");
                        let text = if md.trim().is_empty() {
                            "No matching Vault knowledge found.".to_string()
                        } else {
                            md.to_string()
                        };
                        McpToolCallResult::text(text, Some(val))
                    }
                    Err(_) => {
                        let scope = args.get("scope").and_then(|v| v.as_str());
                        let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(5) as usize;
                        match search_memories_readonly(&resolve_memory_db_path(), &query, scope, limit) {
                            Ok(entries) => McpToolCallResult::text(
                                format!("(offline fallback) found {} matching memories", entries.len()),
                                Some(json!({ "count": entries.len(), "entries": entries, "offlineFallback": true })),
                            ),
                            Err(e) => McpToolCallResult::error(e),
                        }
                    }
                }
            }
            "memory_save" => {
                match self.post_json("/v1/memory", &args).await {
                    Ok(val) => {
                        let id = val.get("id").and_then(|v| v.as_str()).unwrap_or("");
                        let title = val.get("title").and_then(|v| v.as_str()).unwrap_or("");
                        let vp = val.get("vaultPath").and_then(|v| v.as_str()).unwrap_or("");
                        McpToolCallResult::text(
                            format!("Saved Vault note '{title}' ({id}) -> {vp}"),
                            Some(val),
                        )
                    }
                    Err(_) => {
                        let input = SaveMemoryInput {
                            title: args.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                            content: args.get("content").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                            scope: args.get("scope").and_then(|v| v.as_str()).map(String::from),
                            scope_id: args.get("scopeId").and_then(|v| v.as_str()).map(String::from),
                            category: args.get("category").and_then(|v| v.as_str()).map(String::from),
                            tags: args
                                .get("tags")
                                .and_then(|v| v.as_array())
                                .map(|arr| arr.iter().filter_map(|x| x.as_str().map(String::from)).collect())
                                .unwrap_or_default(),
                            importance: args.get("importance").and_then(|v| v.as_i64()),
                        };
                        match save_memory_entry(&resolve_memory_db_path(), input) {
                            Ok(saved) => McpToolCallResult::text(
                                format!("(offline fallback) saved [{}] {} ({})", saved.scope, saved.title, saved.id),
                                Some(serde_json::to_value(saved).unwrap_or_else(|_| json!({}))),
                            ),
                            Err(e) => McpToolCallResult::error(e),
                        }
                    }
                }
            }
            "memory_evolve" => match self.post_json("/v1/memory/evolve", &args).await {
                Ok(val) => {
                    let action = val.get("action").and_then(|v| v.as_str()).unwrap_or("unknown");
                    let id = val.pointer("/entry/id").and_then(|v| v.as_str()).unwrap_or("");
                    let vp = val.pointer("/entry/vaultPath").and_then(|v| v.as_str()).unwrap_or("");
                    let dlp = val.get("dlpRedactions").and_then(|v| v.as_u64()).unwrap_or(0);
                    McpToolCallResult::text(
                        format!("Vault evolution '{action}' -> {id} ({vp}), dlpRedactions={dlp}"),
                        Some(val),
                    )
                }
                Err(e) => McpToolCallResult::error(e),
            },
            "memory_feedback" => {
                let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").trim();
                let outcome = args.get("outcome").and_then(|v| v.as_str()).unwrap_or("verified");
                if id.is_empty() {
                    return Some(McpToolCallResult::error("missing required field: id"));
                }
                let path = format!("/v1/memory/{id}/feedback");
                match self.post_json(&path, &json!({ "outcome": outcome })).await {
                    Ok(val) => {
                        let vc = val.get("verifiedCount").and_then(|v| v.as_i64()).unwrap_or(0);
                        McpToolCallResult::text(
                            format!("Recorded feedback '{outcome}' on {id} (verifiedCount={vc})"),
                            Some(val),
                        )
                    }
                    Err(e) => McpToolCallResult::error(e),
                }
            }
            "memory_vault_sync" => {
                let include = args.get("includeEntities").and_then(|v| v.as_bool()).unwrap_or(true);
                match self.post_json("/v1/memory/vault/sync", &json!({ "includeEntities": include })).await {
                    Ok(val) => McpToolCallResult::text(
                        format!("Vault synced: {val}"),
                        Some(val),
                    ),
                    Err(e) => McpToolCallResult::error(e),
                }
            }
            _ => unreachable!(),
        };
        Some(res)
    }
}

#[cfg(test)]
mod inline_tests {
    use super::*;

    fn seed_temp_db(path: &std::path::Path) {
        let conn = Connection::open(path).unwrap();
        conn.execute_batch(
            "CREATE TABLE memory_entries (
                id TEXT PRIMARY KEY,
                account_id TEXT NOT NULL DEFAULT 'local',
                scope TEXT NOT NULL,
                scope_id TEXT NOT NULL DEFAULT '',
                category TEXT NOT NULL DEFAULT 'general',
                title TEXT NOT NULL,
                summary TEXT NOT NULL DEFAULT '',
                content TEXT NOT NULL,
                tags_json TEXT NOT NULL DEFAULT '[]',
                importance INTEGER NOT NULL DEFAULT 6,
                pinned INTEGER NOT NULL DEFAULT 0,
                source_session_id TEXT,
                access_count INTEGER NOT NULL DEFAULT 0,
                last_accessed_at INTEGER,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                content_hash TEXT NOT NULL
            );",
        )
        .unwrap();
        conn.execute(
            "INSERT INTO memory_entries (id, scope, scope_id, category, title, summary, content, tags_json, importance, pinned, created_at, updated_at, content_hash)
             VALUES (?1, ?2, '', 'convention', ?3, ?4, ?5, ?6, 8, 1, 100, 200, 'h1')",
            params![
                "m1",
                "project",
                "API 规范",
                "所有接口返回 JSON",
                "错误码统一放在 error 字段",
                "[\"api\",\"json\"]"
            ],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO memory_entries (id, scope, scope_id, category, title, summary, content, tags_json, importance, pinned, created_at, updated_at, content_hash)
             VALUES (?1, ?2, '', 'general', ?3, ?4, ?5, ?6, 5, 0, 100, 150, 'h2')",
            params![
                "m2",
                "global",
                "Release Checklist",
                "Verify 3 remotes before tagging",
                "Push main to origin, github, and gitee.",
                "[\"release\"]"
            ],
        )
        .unwrap();
    }

    #[test]
    fn searches_english_cjk_and_missing_db_gracefully() {
        let base = std::env::temp_dir().join(format!(
            "mateone_mem_tool_test_{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&base).unwrap();
        let missing = base.join("missing.db");
        assert!(search_memories_readonly(&missing, "api", None, 5).unwrap().is_empty());

        let db = base.join("memory.db");
        seed_temp_db(&db);

        let zh = search_memories_readonly(&db, "接口", None, 5).unwrap();
        assert_eq!(zh.len(), 1);
        assert_eq!(zh[0].title, "API 规范");

        let en = search_memories_readonly(&db, "remotes", Some("global"), 5).unwrap();
        assert_eq!(en.len(), 1);
        assert_eq!(en[0].id, "m2");

        let empty_q = search_memories_readonly(&db, "", None, 5).unwrap();
        assert_eq!(empty_q.len(), 2);
        assert_eq!(empty_q[0].id, "m1"); // pinned first

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn handles_empty_schema_like_wildcards_and_long_content() {
        let base = std::env::temp_dir().join(format!(
            "mateone_mem_edge_test_{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&base).unwrap();

        let empty_db = base.join("empty.db");
        {
            let _conn = Connection::open(&empty_db).unwrap();
        }
        assert!(search_memories_readonly(&empty_db, "anything", None, 5)
            .unwrap()
            .is_empty());

        let db = base.join("memory.db");
        seed_temp_db(&db);

        assert!(search_memories_readonly(&db, "%", None, 5)
            .unwrap()
            .is_empty());
        assert!(search_memories_readonly(&db, "_", None, 5)
            .unwrap()
            .is_empty());

        let long_cjk = "测".repeat(3000);
        let conn = Connection::open(&db).unwrap();
        conn.execute(
            "INSERT INTO memory_entries (id, scope, scope_id, category, title, summary, content, tags_json, importance, pinned, created_at, updated_at, content_hash)
             VALUES ('m3', 'project', '', 'note', '超长记录', '', ?1, '[]', 4, 0, 100, 300, 'h3')",
            params![long_cjk],
        )
        .unwrap();
        let long_hits = search_memories_readonly(&db, "超长记录", None, 5).unwrap();
        assert_eq!(long_hits.len(), 1);
        assert_eq!(long_hits[0].content.chars().count(), 2001);
        assert!(long_hits[0].content.ends_with('…'));

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn saves_deduplicates_and_makes_memory_searchable() {
        let base = std::env::temp_dir().join(format!(
            "mateone_mem_save_test_{}",
            uuid::Uuid::new_v4().simple()
        ));
        let db = base.join("fresh/memory.db");

        assert!(save_memory_entry(
            &db,
            SaveMemoryInput {
                title: "   ".into(),
                content: "body".into(),
                scope: None,
                scope_id: None,
                category: None,
                tags: vec![],
                importance: None,
            }
        )
        .is_err());

        let first = save_memory_entry(
            &db,
            SaveMemoryInput {
                title: "发布规范".into(),
                content: "每次发布前同步推送三端。".into(),
                scope: Some("project".into()),
                scope_id: Some("mateone".into()),
                category: Some("convention".into()),
                tags: vec!["release".into(), "Release".into(), "git".into()],
                importance: Some(9),
            },
        )
        .unwrap();
        assert!(!first.deduped);

        let hits = search_memories_readonly(&db, "三端", Some("project"), 5).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].id, first.id);
        assert_eq!(hits[0].tags.len(), 2);

        let dup = save_memory_entry(
            &db,
            SaveMemoryInput {
                title: "发布规范".into(),
                content: "每次发布前同步推送三端。".into(),
                scope: Some("project".into()),
                scope_id: Some("mateone".into()),
                category: None,
                tags: vec![],
                importance: None,
            },
        )
        .unwrap();
        assert!(dup.deduped);
        assert_eq!(dup.id, first.id);

        let all = search_memories_readonly(&db, "", None, 10).unwrap();
        assert_eq!(all.len(), 1);

        let _ = std::fs::remove_dir_all(&base);
    }
}
