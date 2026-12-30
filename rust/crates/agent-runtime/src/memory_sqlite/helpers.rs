use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use chrono::{TimeZone, Utc};
use rusqlite::{params, Connection, OptionalExtension};

use super::types::*;

const MAX_QUERY_CHARS: usize = 200;
const MAX_QUERY_TERMS: usize = 8;

pub fn resolve_project_scope(raw_path: &str) -> ProjectScopeResolution {
    let trimmed = raw_path.trim();
    let candidate = if trimmed.is_empty() {
        PathBuf::from(".")
    } else {
        PathBuf::from(trimmed)
    };
    let canonical = fs::canonicalize(&candidate).unwrap_or(candidate);

    let mut cur: Option<&Path> = Some(canonical.as_path());
    while let Some(dir) = cur {
        let git_entry = dir.join(".git");
        if git_entry.is_dir() {
            let root = dir.display().to_string();
            return ProjectScopeResolution {
                scope_id: derive_scope_id(&root),
                project_root: root,
                is_git_repo: true,
            };
        }
        if git_entry.is_file() {
            if let Ok(text) = fs::read_to_string(&git_entry) {
                if let Some(gitdir) = text
                    .lines()
                    .find_map(|l| l.trim().strip_prefix("gitdir:"))
                    .map(str::trim)
                {
                    let resolved_gitdir = if Path::new(gitdir).is_absolute() {
                        PathBuf::from(gitdir)
                    } else {
                        dir.join(gitdir)
                    };
                    let resolved_gitdir =
                        fs::canonicalize(&resolved_gitdir).unwrap_or(resolved_gitdir);
                    if let Some(main_root) = extract_main_repo_from_worktree_gitdir(&resolved_gitdir) {
                        let root = main_root.display().to_string();
                        return ProjectScopeResolution {
                            scope_id: derive_scope_id(&root),
                            project_root: root,
                            is_git_repo: true,
                        };
                    }
                }
            }
            let root = dir.display().to_string();
            return ProjectScopeResolution {
                scope_id: derive_scope_id(&root),
                project_root: root,
                is_git_repo: true,
            };
        }
        cur = dir.parent();
    }

    let root = canonical.display().to_string();
    ProjectScopeResolution {
        scope_id: derive_scope_id(&root),
        project_root: root,
        is_git_repo: false,
    }
}

fn extract_main_repo_from_worktree_gitdir(gitdir: &Path) -> Option<PathBuf> {
    let components: Vec<String> = gitdir
        .components()
        .map(|c| c.as_os_str().to_string_lossy().to_string())
        .collect();
    for (idx, comp) in components.iter().enumerate() {
        if comp == ".git" {
            let next = components.get(idx + 1).map(String::as_str);
            if matches!(next, Some("worktrees") | Some("modules")) && idx > 0 {
                let mut main = PathBuf::new();
                for c in &components[..idx] {
                    main.push(c);
                }
                return Some(main);
            }
        }
    }
    None
}

fn derive_scope_id(root: &str) -> String {
    let name = Path::new(root)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("workspace");
    let slug: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
        .collect();
    let short_hash = fnv1a_hex(root);
    format!("{}-{}", slug.trim_matches('-'), &short_hash[..6])
}

pub(super) const MEMORY_SELECT_COLS: &str =
    "id, account_id, scope, scope_id, category, title, summary, content, \
     tags_json, importance, pinned, source_session_id, access_count, \
     last_accessed_at, created_at, updated_at, \
     entity_type, entity_ref, vault_path, status, confidence, \
     verified_count, injected_count, helped_count, half_life_days, supersedes_id";

pub(super) fn init_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS memory_entries (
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
            content_hash TEXT NOT NULL,
            entity_type TEXT NOT NULL DEFAULT 'note',
            entity_ref TEXT NOT NULL DEFAULT '',
            vault_path TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'active',
            confidence REAL NOT NULL DEFAULT 0.80,
            verified_count INTEGER NOT NULL DEFAULT 0,
            injected_count INTEGER NOT NULL DEFAULT 0,
            helped_count INTEGER NOT NULL DEFAULT 0,
            half_life_days REAL NOT NULL DEFAULT 30.0,
            supersedes_id TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_memory_scope ON memory_entries(scope, scope_id);
        CREATE INDEX IF NOT EXISTS idx_memory_updated ON memory_entries(pinned DESC, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_memory_hash ON memory_entries(content_hash);

        CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
            entry_id UNINDEXED,
            scope UNINDEXED,
            scope_id UNINDEXED,
            title,
            summary,
            content,
            tags_text,
            tokenize='porter unicode61'
        );

        CREATE TABLE IF NOT EXISTS memory_edges (
            id TEXT PRIMARY KEY,
            source_id TEXT NOT NULL REFERENCES memory_entries(id) ON DELETE CASCADE,
            target_id TEXT NOT NULL REFERENCES memory_entries(id) ON DELETE CASCADE,
            relation TEXT NOT NULL DEFAULT 'relates_to',
            weight REAL NOT NULL DEFAULT 1.0,
            created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_memory_edges_source ON memory_edges(source_id);
        CREATE INDEX IF NOT EXISTS idx_memory_edges_target ON memory_edges(target_id);",
    )
    .map_err(|e| format!("init sqlite memory schema failed: {e}"))?;

    // Idempotent schema migrations for pre-Vault memory.db files
    ensure_column(conn, "memory_entries", "entity_type", "TEXT NOT NULL DEFAULT 'note'")?;
    ensure_column(conn, "memory_entries", "entity_ref", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(conn, "memory_entries", "vault_path", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(conn, "memory_entries", "status", "TEXT NOT NULL DEFAULT 'active'")?;
    ensure_column(conn, "memory_entries", "confidence", "REAL NOT NULL DEFAULT 0.80")?;
    ensure_column(conn, "memory_entries", "verified_count", "INTEGER NOT NULL DEFAULT 0")?;
    ensure_column(conn, "memory_entries", "injected_count", "INTEGER NOT NULL DEFAULT 0")?;
    ensure_column(conn, "memory_entries", "helped_count", "INTEGER NOT NULL DEFAULT 0")?;
    ensure_column(conn, "memory_entries", "half_life_days", "REAL NOT NULL DEFAULT 30.0")?;
    ensure_column(conn, "memory_entries", "supersedes_id", "TEXT")?;

    conn.execute_batch(
        "CREATE INDEX IF NOT EXISTS idx_memory_entity ON memory_entries(entity_type, entity_ref);
         CREATE INDEX IF NOT EXISTS idx_memory_status ON memory_entries(status);",
    )
    .map_err(|e| format!("create vault indexes failed: {e}"))
}

fn ensure_column(conn: &Connection, table: &str, col: &str, ddl: &str) -> Result<(), String> {
    let mut stmt = conn
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|e| format!("table_info {table}: {e}"))?;
    let existing: Vec<String> = stmt
        .query_map([], |r| r.get::<_, String>(1))
        .map_err(|e| format!("query table_info {table}: {e}"))?
        .filter_map(Result::ok)
        .collect();
    if !existing.iter().any(|name| name == col) {
        conn.execute(&format!("ALTER TABLE {table} ADD COLUMN {col} {ddl}"), [])
            .map_err(|e| format!("add column {table}.{col}: {e}"))?;
    }
    Ok(())
}

pub(super) fn get_memory_conn(conn: &Connection, id: &str) -> Result<Option<MemoryEntryRecord>, String> {
    conn.query_row(
        &format!("SELECT {MEMORY_SELECT_COLS} FROM memory_entries WHERE id = ?1"),
        params![id],
        row_to_record,
    )
    .optional()
    .map_err(|e| format!("get_memory_conn failed: {e}"))
}

pub(super) fn row_to_record(row: &rusqlite::Row<'_>) -> rusqlite::Result<MemoryEntryRecord> {
    let raw_scope_id: String = row.get(3)?;
    let tags_json: String = row.get(8)?;
    let tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();
    let pinned_int: i64 = row.get(10)?;
    Ok(MemoryEntryRecord {
        id: row.get(0)?,
        account_id: row.get(1)?,
        scope: row.get(2)?,
        scope_id: if raw_scope_id.is_empty() {
            None
        } else {
            Some(raw_scope_id)
        },
        category: row.get(4)?,
        title: row.get(5)?,
        summary: row.get(6)?,
        content: row.get(7)?,
        tags_json,
        tags,
        importance: row.get(9)?,
        pinned: pinned_int != 0,
        source_session_id: row.get(11)?,
        access_count: row.get(12)?,
        last_accessed_at: row.get(13)?,
        created_at: row.get(14)?,
        updated_at: row.get(15)?,
        entity_type: row.get::<_, String>(16).unwrap_or_else(|_| "note".to_string()),
        entity_ref: row.get::<_, String>(17).unwrap_or_default(),
        vault_path: row.get::<_, String>(18).unwrap_or_default(),
        status: row.get::<_, String>(19).unwrap_or_else(|_| "active".to_string()),
        confidence: row.get::<_, f64>(20).unwrap_or(0.80),
        verified_count: row.get::<_, i64>(21).unwrap_or(0),
        injected_count: row.get::<_, i64>(22).unwrap_or(0),
        helped_count: row.get::<_, i64>(23).unwrap_or(0),
        half_life_days: row.get::<_, f64>(24).unwrap_or(30.0),
        supersedes_id: row.get::<_, Option<String>>(25).unwrap_or(None),
    })
}

#[allow(clippy::too_many_arguments)]
pub(super) fn sync_fts_insert(
    conn: &Connection,
    entry_id: &str,
    scope: &str,
    scope_id: &str,
    title: &str,
    summary: &str,
    content: &str,
    tags_text: &str,
) -> Result<(), String> {
    conn.execute(
        "INSERT INTO memory_fts (entry_id, scope, scope_id, title, summary, content, tags_text)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![entry_id, scope, scope_id, title, summary, content, tags_text],
    )
    .map_err(|e| format!("insert memory_fts failed: {e}"))?;
    Ok(())
}

pub(super) fn sync_fts_delete(conn: &Connection, entry_id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM memory_fts WHERE entry_id = ?1", params![entry_id])
        .map_err(|e| format!("delete memory_fts failed: {e}"))?;
    Ok(())
}

pub(super) fn build_index_snapshot_conn(
    conn: &Connection,
    scope_id: Option<&str>,
) -> Result<MemoryIndexSnapshot, String> {
    struct IndexRow {
        scope: String,
        scope_id: Option<String>,
        category: String,
        title: String,
        summary: String,
        pinned: bool,
        updated_at: i64,
    }
    let mut stmt = conn
        .prepare(
            "SELECT scope, scope_id, category, title, summary, pinned, updated_at
             FROM memory_entries
             WHERE status NOT IN ('archived', 'superseded')
             ORDER BY pinned DESC, importance DESC, updated_at DESC",
        )
        .map_err(|e| format!("prepare index snapshot: {e}"))?;
    let all = stmt
        .query_map([], |r| {
            let raw_sid: String = r.get(1)?;
            Ok(IndexRow {
                scope: r.get(0)?,
                scope_id: if raw_sid.is_empty() { None } else { Some(raw_sid) },
                category: r.get(2)?,
                title: r.get(3)?,
                summary: r.get(4)?,
                pinned: r.get::<_, i64>(5)? != 0,
                updated_at: r.get(6)?,
            })
        })
        .map_err(|e| format!("query index snapshot: {e}"))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("collect index snapshot: {e}"))?;

    let fmt_line = |entry: &IndexRow| -> String {
        let day = Utc
            .timestamp_millis_opt(entry.updated_at)
            .single()
            .map(|dt| dt.format("%Y-%m-%d").to_string())
            .unwrap_or_else(|| "unknown".to_string());
        let pin_mark = if entry.pinned { "[pinned] " } else { "" };
        format!(
            "- {pin_mark}**{}** ({}) — {} _(updated {day})_\n",
            entry.title, entry.category, entry.summary
        )
    };

    let org_entries: Vec<&IndexRow> =
        all.iter().filter(|e| e.scope == "organization").collect();
    let user_entries: Vec<&IndexRow> =
        all.iter().filter(|e| e.scope == "user").collect();
    let project_entries: Vec<&IndexRow> = all
        .iter()
        .filter(|e| {
            e.scope == "project"
                && match scope_id.map(str::trim).filter(|s| !s.is_empty()) {
                    Some(sid) => e.scope_id.as_deref() == Some(sid) || e.scope_id.is_none(),
                    None => true,
                }
        })
        .collect();
    let other_entries: Vec<&IndexRow> = all
        .iter()
        .filter(|e| e.scope == "companion" || e.scope == "session")
        .collect();

    let mut md = String::from("# MEMORY.md\n");
    let mut count = 0usize;

    if !org_entries.is_empty() {
        md.push_str("\n## Organization Shared Brain\n");
        for e in org_entries.iter().take(30) {
            md.push_str(&fmt_line(e));
            count += 1;
        }
    }
    if !user_entries.is_empty() {
        md.push_str("\n## About You\n");
        for e in &user_entries {
            md.push_str(&fmt_line(e));
            count += 1;
        }
    }
    if !project_entries.is_empty() {
        md.push_str("\n## Project Memory\n");
        for e in &project_entries {
            md.push_str(&fmt_line(e));
            count += 1;
        }
    }
    if !other_entries.is_empty() {
        md.push_str("\n## Companion & Session Highlights\n");
        for e in other_entries.iter().take(20) {
            md.push_str(&fmt_line(e));
            count += 1;
        }
    }

    let bytes = md.len();
    let status = if bytes >= INDEX_HARD_LIMIT_BYTES {
        "exceeded"
    } else if bytes >= INDEX_SOFT_LIMIT_BYTES {
        "warning"
    } else {
        "ok"
    };

    Ok(MemoryIndexSnapshot {
        markdown: md,
        bytes,
        soft_limit_bytes: INDEX_SOFT_LIMIT_BYTES,
        hard_limit_bytes: INDEX_HARD_LIMIT_BYTES,
        status: status.to_string(),
        entry_count: count,
    })
}

pub(super) fn normalize_scope(raw: Option<&str>) -> String {
    match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("organization" | "org" | "team" | "shared") => "organization".to_string(),
        Some(v @ ("user" | "companion" | "project" | "session")) => v.to_string(),
        _ => "project".to_string(),
    }
}

pub(super) fn normalize_category(raw: Option<&str>) -> String {
    match raw.map(str::trim) {
        Some(v @ ("user_profile" | "preference" | "project_rule" | "reference" | "general")) => {
            v.to_string()
        }
        _ => "general".to_string(),
    }
}

pub(super) fn normalize_entity_type(raw: Option<&str>) -> String {
    match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some(
            v @ ("ssh_host"
            | "database"
            | "repo_module"
            | "api_service"
            | "runbook"
            | "incident"
            | "episode"
            | "note"),
        ) => v.to_string(),
        Some("ssh" | "host" | "server") => "ssh_host".to_string(),
        Some("db" | "datasource" | "connection") => "database".to_string(),
        Some("repo" | "code" | "architecture") => "repo_module".to_string(),
        Some("api" | "endpoint" | "service") => "api_service".to_string(),
        Some("playbook" | "sop") => "runbook".to_string(),
        Some("postmortem" | "outage") => "incident".to_string(),
        _ => "note".to_string(),
    }
}

pub(super) fn normalize_status(raw: Option<&str>) -> String {
    match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some(v @ ("active" | "pending_review" | "superseded" | "archived")) => v.to_string(),
        _ => "active".to_string(),
    }
}

pub(super) fn normalize_tags(explicit: &[String], tags_json: Option<&str>) -> Vec<String> {
    let mut raw: Vec<String> = explicit.to_vec();
    if raw.is_empty() {
        if let Some(json_str) = tags_json.map(str::trim).filter(|s| !s.is_empty()) {
            if let Ok(parsed) = serde_json::from_str::<Vec<String>>(json_str) {
                raw = parsed;
            }
        }
    }
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for t in raw {
        let trimmed = t.trim();
        if trimmed.is_empty() {
            continue;
        }
        let lower = trimmed.to_lowercase();
        if seen.insert(lower) {
            out.push(trimmed.to_string());
        }
    }
    out
}

pub(super) fn derive_summary(content: &str) -> String {
    let collapsed = content.split_whitespace().collect::<Vec<_>>().join(" ");
    let first_sentence = collapsed
        .split(['。', '！', '？', '\n'])
        .next()
        .unwrap_or(&collapsed)
        .trim();
    let base = if first_sentence.is_empty() {
        collapsed.as_str()
    } else {
        first_sentence
    };
    truncate_chars(base, 140)
}

fn truncate_chars(text: &str, max_chars: usize) -> String {
    let mut chars = text.chars();
    let collected: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{collected}…")
    } else {
        collected
    }
}

pub(super) fn compute_content_hash(scope: &str, scope_id: &str, title: &str, content: &str) -> String {
    let normalized = format!(
        "{}|{}|{}|{}",
        scope.trim(),
        scope_id.trim(),
        normalize_ws_lower(title),
        normalize_ws_lower(content)
    );
    fnv1a_hex(&normalized)
}

pub(super) fn normalize_dedup_key(title: &str, content: &str) -> String {
    let norm_title = normalize_ws_lower(title);
    let norm_body = normalize_ws_lower(content);
    let combined = format!("{norm_title}|{norm_body}");
    fnv1a_hex(&combined)
}

fn normalize_ws_lower(input: &str) -> String {
    input
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

fn fnv1a_hex(input: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in input.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

pub(super) struct ParsedQuery {
    pub(super) terms: Vec<String>,
}

pub(super) fn parse_query(query: &str) -> ParsedQuery {
    let trimmed: String = query.trim().chars().take(MAX_QUERY_CHARS).collect();
    let mut seen = HashSet::new();
    let mut terms = Vec::new();
    for raw in trimmed.split_whitespace() {
        if raw.is_empty() {
            continue;
        }
        let key = raw.to_lowercase();
        if !seen.insert(key) {
            continue;
        }
        terms.push(raw.to_string());
        if terms.len() >= MAX_QUERY_TERMS {
            break;
        }
    }
    ParsedQuery { terms }
}

pub(super) fn build_fts_query(terms: &[String]) -> Option<String> {
    let parts: Vec<String> = terms
        .iter()
        .filter(|t| t.chars().any(|c| c.is_alphanumeric()))
        .map(|t| format!("\"{}\"", t.replace('"', "\"\"")))
        .collect();
    if parts.is_empty() {
        None
    } else {
        Some(parts.join(" OR "))
    }
}

pub(super) fn escape_like_pattern(term: &str) -> String {
    let mut out = String::with_capacity(term.len());
    for ch in term.chars() {
        if matches!(ch, '!' | '%' | '_') {
            out.push('!');
        }
        out.push(ch);
    }
    out
}

pub(super) fn score_like_entry(entry: &MemoryEntryRecord, terms: &[String]) -> (f64, String) {
    let title_l = entry.title.to_lowercase();
    let summary_l = entry.summary.to_lowercase();
    let content_l = entry.content.to_lowercase();
    let tags_l = entry.tags.join(" ").to_lowercase();

    let mut raw_score = 0.0f64;
    let mut matched_terms = 0usize;
    let mut first_body_hit: Option<(usize, String)> = None;

    for term in terms {
        let term_l = term.to_lowercase();
        let mut hit = false;
        if title_l.contains(&term_l) {
            raw_score += 12.0;
            hit = true;
        }
        if summary_l.contains(&term_l) || tags_l.contains(&term_l) {
            raw_score += 6.0;
            hit = true;
        }
        if let Some(pos) = content_l.find(&term_l) {
            raw_score += 6.0;
            hit = true;
            if first_body_hit.is_none() {
                first_body_hit = Some((pos, term.clone()));
            }
        }
        if hit {
            matched_terms += 1;
        }
    }

    if matched_terms == 0 {
        return (0.0, String::new());
    }
    let ratio = (matched_terms as f64) / (terms.len().max(1) as f64);
    let normalized = (0.32 + ratio * 0.35 + (raw_score.min(24.0) / 24.0) * 0.18).clamp(0.1, 0.85);
    let snippet = build_marked_snippet(entry, terms, first_body_hit.as_ref());
    (normalized, snippet)
}

fn build_marked_snippet(
    entry: &MemoryEntryRecord,
    terms: &[String],
    first_body_hit: Option<&(usize, String)>,
) -> String {
    let source = if let Some((byte_pos, _)) = first_body_hit {
        slice_window_around(&entry.content, *byte_pos, 48, 110)
    } else if !entry.summary.is_empty() {
        entry.summary.clone()
    } else {
        truncate_chars(&entry.content, 160)
    };
    mark_terms_in_text(&source, terms)
}

fn slice_window_around(text: &str, byte_pos: usize, before_chars: usize, after_chars: usize) -> String {
    let clamped = byte_pos.min(text.len());
    let char_idx = text[..clamped].chars().count();
    let total_chars = text.chars().count();
    let start_char = char_idx.saturating_sub(before_chars);
    let end_char = (char_idx + after_chars).min(total_chars);
    let slice: String = text
        .chars()
        .skip(start_char)
        .take(end_char.saturating_sub(start_char))
        .collect();
    let prefix = if start_char > 0 { "…" } else { "" };
    let suffix = if end_char < total_chars { "…" } else { "" };
    format!("{prefix}{}{suffix}", slice.trim())
}

fn mark_terms_in_text(text: &str, terms: &[String]) -> String {
    let mut result = text.to_string();
    for term in terms {
        let t = term.trim();
        if t.is_empty() {
            continue;
        }
        let lower_res = result.to_lowercase();
        let lower_t = t.to_lowercase();
        if let Some(idx) = lower_res.find(&lower_t) {
            if result.is_char_boundary(idx) && (idx + t.len()) <= result.len() {
                // Safe slice only when lowercase length equals original byte length
                if lower_res.len() == result.len() && result.is_char_boundary(idx + t.len()) {
                    let matched = result[idx..idx + t.len()].to_string();
                    result = format!(
                        "{}<mark>{matched}</mark>{}",
                        &result[..idx],
                        &result[idx + t.len()..]
                    );
                } else if let Some(exact_idx) = result.find(t) {
                    let matched = result[exact_idx..exact_idx + t.len()].to_string();
                    result = format!(
                        "{}<mark>{matched}</mark>{}",
                        &result[..exact_idx],
                        &result[exact_idx + t.len()..]
                    );
                }
            }
        }
    }
    result
}

