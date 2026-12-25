use std::path::PathBuf;
use std::sync::Arc;

use rusqlite::{params, Connection, OpenFlags};
use serde::Serialize;
use serde_json::json;

use crate::host::McpGatewayHost;
use crate::jsonrpc::{McpToolCallResult, McpToolDefinition};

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
    if let Ok(explicit) = std::env::var("MATEONE_MEMORY_DB") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    if let Ok(home) = std::env::var("MATEONE_HOME") {
        let trimmed = home.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed).join("memory.db");
        }
    }
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home).join(".mateone").join("memory.db")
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
}

#[cfg(test)]
mod tests {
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
}
