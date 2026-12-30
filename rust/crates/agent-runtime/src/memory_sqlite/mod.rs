pub mod algorithms;
mod helpers;
pub mod types;
pub mod vault;
#[cfg(test)]
mod tests;

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::local_store::LocalMemory;
use algorithms::{
    compute_actr_activation, compute_actr_from_fields, compute_beta_utility,
    compute_beta_utility_from_counts, compute_ppr, mmr_rerank_and_pack, text_cosine_similarity,
    CandidateScore, FeatureVec,
};
pub use helpers::resolve_project_scope;
use helpers::*;
pub use types::*;
use vault::{
    default_vault_rel_path, delete_entry_from_vault, ensure_vault_layout, extract_wikilinks,
    parse_vault_markdown, redact_vault_secrets, resolve_vault_dir, walk_vault_markdown_files,
    write_entry_to_vault,
};

const DAY_MS: i64 = 86_400_000;

pub struct SqliteMemoryStore {
    db_path: PathBuf,
    conn: Mutex<Connection>,
}

impl SqliteMemoryStore {
    pub fn default_db_path() -> PathBuf {
        if let Ok(explicit_dir) = std::env::var("MATEONE_DATA_DIR") {
            let trimmed = explicit_dir.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed).join("memory.db");
            }
        }
        let home = std::env::var("HOME")
            .or_else(|_| std::env::var("USERPROFILE"))
            .unwrap_or_else(|_| ".".to_string());
        PathBuf::from(home).join(".mateone").join("memory.db")
    }

    pub fn open_default() -> Result<Self, String> {
        Self::open_at(Self::default_db_path())
    }

    pub fn open_at<P: Into<PathBuf>>(path: P) -> Result<Self, String> {
        let db_path = path.into();
        if let Some(parent) = db_path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("create memory db dir failed: {e}"))?;
        }
        let conn = Connection::open(&db_path).map_err(|e| format!("open sqlite failed: {e}"))?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;
             PRAGMA busy_timeout = 5000;
             PRAGMA temp_store = MEMORY;
             PRAGMA cache_size = -16000;
             PRAGMA mmap_size = 67108864;",
        )
        .map_err(|e| format!("configure sqlite pragmas failed: {e}"))?;

        init_schema(&conn)?;
        Ok(Self {
            db_path,
            conn: Mutex::new(conn),
        })
    }

    pub fn db_path(&self) -> &Path {
        &self.db_path
    }

    pub fn vault_dir(&self) -> PathBuf {
        resolve_vault_dir(&self.db_path)
    }

    pub fn migrate_legacy_memories(&self, legacy: &[LocalMemory]) -> Result<usize, String> {
        if legacy.is_empty() {
            return Ok(0);
        }
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| "memory db lock poisoned".to_string())?;
        let tx = conn
            .transaction()
            .map_err(|e| format!("legacy migration begin tx: {e}"))?;
        let mut inserted = 0usize;
        for m in legacy {
            let exists: Option<i64> = tx
                .query_row(
                    "SELECT 1 FROM memory_entries WHERE id = ?1",
                    params![m.id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| format!("check legacy memory exists: {e}"))?;
            if exists.is_some() {
                continue;
            }
            let scope = normalize_scope(Some(m.scope.as_str()));
            let title = m.title.trim().to_string();
            let content = m.content.trim().to_string();
            if title.is_empty() || content.is_empty() {
                continue;
            }
            let summary = derive_summary(&content);
            let tags = normalize_tags(&m.tags, None);
            let tags_json = serde_json::to_string(&tags).unwrap_or_else(|_| "[]".to_string());
            let hash = compute_content_hash(&scope, "", &title, &content);
            tx.execute(
                "INSERT INTO memory_entries (
                    id, account_id, scope, scope_id, category, title, summary, content,
                    tags_json, importance, pinned, source_session_id, access_count,
                    last_accessed_at, created_at, updated_at, content_hash
                 ) VALUES (?1, 'local', ?2, '', 'general', ?3, ?4, ?5, ?6, 6, 0, NULL, 0, NULL, ?7, ?8, ?9)",
                params![
                    m.id,
                    scope,
                    title,
                    summary,
                    content,
                    tags_json,
                    m.created_at,
                    m.updated_at,
                    hash,
                ],
            )
            .map_err(|e| format!("insert legacy memory failed: {e}"))?;
            sync_fts_insert(
                &tx,
                &m.id,
                &scope,
                "",
                &title,
                &summary,
                &content,
                &tags.join(" "),
            )?;
            inserted += 1;
        }
        tx.commit()
            .map_err(|e| format!("legacy migration commit: {e}"))?;
        Ok(inserted)
    }

    pub fn list_memories(
        &self,
        scope: Option<&str>,
        scope_id: Option<&str>,
        category: Option<&str>,
        limit: Option<usize>,
    ) -> Result<Vec<MemoryEntryRecord>, MemoryOpError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
        let mut sql = format!("SELECT {MEMORY_SELECT_COLS} FROM memory_entries WHERE 1=1");
        let mut boxed_params: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();
        if let Some(sc) = scope.map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
            sql.push_str(" AND scope = ?");
            boxed_params.push(Box::new(normalize_scope(Some(sc))));
        }
        if let Some(sid) = scope_id.map(str::trim).filter(|s| !s.is_empty()) {
            sql.push_str(" AND scope_id = ?");
            boxed_params.push(Box::new(sid.to_string()));
        }
        if let Some(cat) = category.map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
            sql.push_str(" AND category = ?");
            boxed_params.push(Box::new(normalize_category(Some(cat))));
        }
        sql.push_str(" ORDER BY pinned DESC, importance DESC, updated_at DESC LIMIT ?");
        let lim = limit.unwrap_or(200).clamp(1, 1000) as i64;
        boxed_params.push(Box::new(lim));

        let param_refs: Vec<&dyn rusqlite::ToSql> =
            boxed_params.iter().map(|b| b.as_ref()).collect();
        let mut stmt = conn
            .prepare(&sql)
            .map_err(|e| MemoryOpError::Internal(format!("prepare list_memories: {e}")))?;
        let rows = stmt
            .query_map(param_refs.as_slice(), row_to_record)
            .map_err(|e| MemoryOpError::Internal(format!("query list_memories: {e}")))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| MemoryOpError::Internal(format!("decode row: {e}")))?);
        }
        Ok(out)
    }

    pub fn get_memory(&self, id: &str) -> Result<Option<MemoryEntryRecord>, MemoryOpError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
        get_memory_conn(&conn, id).map_err(MemoryOpError::Internal)
    }

    pub fn create_memory(
        &self,
        input: CreateMemoryInput,
    ) -> Result<CreateMemoryResponse, MemoryOpError> {
        let title = input.title.trim().to_string();
        let content = input.content.trim().to_string();
        if title.is_empty() {
            return Err(MemoryOpError::BadRequest("memory title is required".into()));
        }
        if content.is_empty() {
            return Err(MemoryOpError::BadRequest("memory content is required".into()));
        }

        let scope = normalize_scope(input.scope.as_deref());
        let scope_id = input
            .scope_id
            .as_deref()
            .map(str::trim)
            .unwrap_or("")
            .to_string();
        let category = normalize_category(input.category.as_deref());
        let summary = input
            .summary
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| derive_summary(&content));
        let tags = normalize_tags(input.tags.as_deref().unwrap_or(&[]), input.tags_json.as_deref());
        let tags_json = serde_json::to_string(&tags).unwrap_or_else(|_| "[]".to_string());
        let importance = input.importance.unwrap_or(6).clamp(1, 10);
        let pinned = input.pinned.unwrap_or(false);
        let source_session_id = input
            .source_session_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);
        let now = Utc::now().timestamp_millis();
        let id = input
            .id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| format!("mem_{}", Uuid::new_v4().simple()));
        let entity_type = normalize_entity_type(input.entity_type.as_deref());
        let entity_ref = input
            .entity_ref
            .as_deref()
            .map(str::trim)
            .unwrap_or("")
            .to_string();
        let status = normalize_status(input.status.as_deref());
        let confidence = input.confidence.unwrap_or(0.80).clamp(0.05, 1.0);
        let half_life_days = input.half_life_days.unwrap_or(30.0).clamp(7.0, 365.0);
        let supersedes_id = input
            .supersedes_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);
        let vault_path = default_vault_rel_path(&entity_type, &entity_ref, &title, &id, &status);
        let hash = compute_content_hash(&scope, &scope_id, &title, &content);

        let mut conn = self
            .conn
            .lock()
            .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
        let tx = conn
            .transaction()
            .map_err(|e| MemoryOpError::Internal(format!("begin create tx: {e}")))?;

        tx.execute(
            "INSERT INTO memory_entries (
                id, account_id, scope, scope_id, category, title, summary, content,
                tags_json, importance, pinned, source_session_id, access_count,
                last_accessed_at, created_at, updated_at, content_hash,
                entity_type, entity_ref, vault_path, status, confidence,
                verified_count, injected_count, helped_count, half_life_days, supersedes_id
             ) VALUES (?1, 'local', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, NULL, ?12, ?12, ?13,
                       ?14, ?15, ?16, ?17, ?18, 0, 0, 0, ?19, ?20)",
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
                if pinned { 1 } else { 0 },
                source_session_id,
                now,
                hash,
                entity_type,
                entity_ref,
                vault_path,
                status,
                confidence,
                half_life_days,
                supersedes_id,
            ],
        )
        .map_err(|e| MemoryOpError::Internal(format!("insert memory failed: {e}")))?;

        sync_fts_insert(
            &tx,
            &id,
            &scope,
            &scope_id,
            &title,
            &summary,
            &content,
            &tags.join(" "),
        )
        .map_err(MemoryOpError::Internal)?;

        let cutoff = now - DAY_MS;
        let mut recent_stmt = tx
            .prepare(
                "SELECT id, scope, title, updated_at FROM memory_entries
                 WHERE scope = ?1 AND scope_id = ?2 AND id != ?3 AND updated_at >= ?4
                 ORDER BY updated_at DESC LIMIT 5",
            )
            .map_err(|e| MemoryOpError::Internal(format!("prepare savedRecently: {e}")))?;
        let saved_recently = recent_stmt
            .query_map(params![scope, scope_id, id, cutoff], |r| {
                Ok(MemoryRecentSummary {
                    id: r.get(0)?,
                    scope: r.get(1)?,
                    title: r.get(2)?,
                    updated_at: r.get(3)?,
                })
            })
            .map_err(|e| MemoryOpError::Internal(format!("query savedRecently: {e}")))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| MemoryOpError::Internal(format!("collect savedRecently: {e}")))?;
        drop(recent_stmt);

        tx.commit()
            .map_err(|e| MemoryOpError::Internal(format!("commit create memory: {e}")))?;

        let entry = get_memory_conn(&conn, &id)
            .map_err(MemoryOpError::Internal)?
            .ok_or_else(|| MemoryOpError::Internal("created memory missing".into()))?;
        let _ = write_entry_to_vault(&self.vault_dir(), &entry);
        let _ = sync_wikilinks_for_entry_conn(&conn, &entry);
        let snapshot = build_index_snapshot_conn(&conn, None).map_err(MemoryOpError::Internal)?;
        let budget_warning = if snapshot.bytes >= INDEX_HARD_LIMIT_BYTES {
            Some(format!(
                "Memory index reached {} bytes (hard budget {} bytes). Consolidate or prune older entries.",
                snapshot.bytes, INDEX_HARD_LIMIT_BYTES
            ))
        } else if snapshot.bytes >= INDEX_SOFT_LIMIT_BYTES {
            Some(format!(
                "Memory index reached {} bytes (soft budget {} bytes).",
                snapshot.bytes, INDEX_SOFT_LIMIT_BYTES
            ))
        } else {
            None
        };

        Ok(CreateMemoryResponse {
            entry,
            saved_recently,
            budget_warning,
        })
    }

    pub fn update_memory(
        &self,
        id: &str,
        input: UpdateMemoryInput,
    ) -> Result<MemoryEntryRecord, MemoryOpError> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
        let existing = get_memory_conn(&conn, id)
            .map_err(MemoryOpError::Internal)?
            .ok_or_else(|| MemoryOpError::NotFound(format!("memory not found: {id}")))?;

        if let Some(expected) = input.expected_updated_at {
            if existing.updated_at != expected {
                return Err(MemoryOpError::Conflict(Box::new(existing)));
            }
        }

        let scope = input
            .scope
            .as_deref()
            .map(|s| normalize_scope(Some(s)))
            .unwrap_or(existing.scope);
        let scope_id = match input.scope_id {
            Some(s) => s.trim().to_string(),
            None => existing.scope_id.unwrap_or_default(),
        };
        let category = input
            .category
            .as_deref()
            .map(|c| normalize_category(Some(c)))
            .unwrap_or(existing.category);
        let title = match input.title {
            Some(t) => {
                let trimmed = t.trim().to_string();
                if trimmed.is_empty() {
                    return Err(MemoryOpError::BadRequest("title cannot be empty".into()));
                }
                trimmed
            }
            None => existing.title,
        };
        let content_changed = input.content.is_some();
        let content = match input.content {
            Some(c) => {
                let trimmed = c.trim().to_string();
                if trimmed.is_empty() {
                    return Err(MemoryOpError::BadRequest("content cannot be empty".into()));
                }
                trimmed
            }
            None => existing.content,
        };
        let summary = match input.summary {
            Some(s) if !s.trim().is_empty() => s.trim().to_string(),
            _ if content_changed => derive_summary(&content),
            _ => existing.summary,
        };
        let tags = if input.tags.is_some() || input.tags_json.is_some() {
            normalize_tags(
                input.tags.as_deref().unwrap_or(&[]),
                input.tags_json.as_deref(),
            )
        } else {
            existing.tags
        };
        let tags_json = serde_json::to_string(&tags).unwrap_or_else(|_| "[]".to_string());
        let importance = input.importance.unwrap_or(existing.importance).clamp(1, 10);
        let pinned = input.pinned.unwrap_or(existing.pinned);
        let entity_type = input
            .entity_type
            .as_deref()
            .map(|e| normalize_entity_type(Some(e)))
            .unwrap_or(existing.entity_type);
        let entity_ref = match input.entity_ref {
            Some(r) => r.trim().to_string(),
            None => existing.entity_ref,
        };
        let status = input
            .status
            .as_deref()
            .map(|s| normalize_status(Some(s)))
            .unwrap_or(existing.status);
        let confidence = input.confidence.unwrap_or(existing.confidence).clamp(0.05, 1.0);
        let half_life_days = input
            .half_life_days
            .unwrap_or(existing.half_life_days)
            .clamp(7.0, 365.0);
        let supersedes_id = match input.supersedes_id {
            Some(s) => {
                let t = s.trim().to_string();
                if t.is_empty() { None } else { Some(t) }
            }
            None => existing.supersedes_id,
        };
        let vault_path = if existing.vault_path.trim().is_empty() {
            default_vault_rel_path(&entity_type, &entity_ref, &title, id, &status)
        } else {
            existing.vault_path
        };
        let now = Utc::now().timestamp_millis();
        let hash = compute_content_hash(&scope, &scope_id, &title, &content);

        let tx = conn
            .transaction()
            .map_err(|e| MemoryOpError::Internal(format!("begin update tx: {e}")))?;
        tx.execute(
            "UPDATE memory_entries
             SET scope = ?2, scope_id = ?3, category = ?4, title = ?5, summary = ?6,
                 content = ?7, tags_json = ?8, importance = ?9, pinned = ?10,
                 updated_at = ?11, content_hash = ?12,
                 entity_type = ?13, entity_ref = ?14, vault_path = ?15, status = ?16,
                 confidence = ?17, half_life_days = ?18, supersedes_id = ?19
             WHERE id = ?1",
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
                if pinned { 1 } else { 0 },
                now,
                hash,
                entity_type,
                entity_ref,
                vault_path,
                status,
                confidence,
                half_life_days,
                supersedes_id,
            ],
        )
        .map_err(|e| MemoryOpError::Internal(format!("update memory row failed: {e}")))?;

        sync_fts_delete(&tx, id).map_err(MemoryOpError::Internal)?;
        sync_fts_insert(
            &tx,
            id,
            &scope,
            &scope_id,
            &title,
            &summary,
            &content,
            &tags.join(" "),
        )
        .map_err(MemoryOpError::Internal)?;
        tx.commit()
            .map_err(|e| MemoryOpError::Internal(format!("commit update memory: {e}")))?;

        let updated = get_memory_conn(&conn, id)
            .map_err(MemoryOpError::Internal)?
            .ok_or_else(|| MemoryOpError::Internal("updated memory missing".into()))?;
        let _ = write_entry_to_vault(&self.vault_dir(), &updated);
        let _ = sync_wikilinks_for_entry_conn(&conn, &updated);
        Ok(updated)
    }

    pub fn delete_memory(&self, id: &str) -> Result<bool, MemoryOpError> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
        let existing_vault_path = get_memory_conn(&conn, id)
            .map_err(MemoryOpError::Internal)?
            .map(|e| e.vault_path);
        let tx = conn
            .transaction()
            .map_err(|e| MemoryOpError::Internal(format!("begin delete tx: {e}")))?;
        sync_fts_delete(&tx, id).map_err(MemoryOpError::Internal)?;
        let affected = tx
            .execute("DELETE FROM memory_entries WHERE id = ?1", params![id])
            .map_err(|e| MemoryOpError::Internal(format!("delete memory failed: {e}")))?;
        tx.commit()
            .map_err(|e| MemoryOpError::Internal(format!("commit delete memory: {e}")))?;
        if affected > 0 {
            if let Some(vp) = existing_vault_path {
                delete_entry_from_vault(&self.vault_dir(), &vp);
            }
        }
        Ok(affected > 0)
    }

    pub fn search_memories(
        &self,
        query: &str,
        scope: Option<&str>,
        scope_id: Option<&str>,
        limit: usize,
    ) -> Result<Vec<ScoredMemoryHit>, MemoryOpError> {
        let parsed = parse_query(query);
        if parsed.terms.is_empty() {
            return Ok(Vec::new());
        }
        let lim = limit.clamp(1, 50);
        let scope_filter = scope.map(str::trim).filter(|s| !s.is_empty() && *s != "all");
        let scope_id_filter = scope_id.map(str::trim).filter(|s| !s.is_empty());

        let mut conn = self
            .conn
            .lock()
            .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
        let now = Utc::now().timestamp_millis();

        let mut merged: HashMap<String, (f64, String, String)> = HashMap::new();

        // Path A: SQLite FTS5 MATCH with BM25 ranking
        if let Some(fts_query) = build_fts_query(&parsed.terms) {
            let mut sql = String::from(
                "SELECT entry_id, snippet(memory_fts, -1, '<mark>', '</mark>', '…', 10), bm25(memory_fts)
                 FROM memory_fts WHERE memory_fts MATCH ?",
            );
            let mut boxed: Vec<Box<dyn rusqlite::ToSql>> = vec![Box::new(fts_query)];
            if let Some(sc) = scope_filter {
                sql.push_str(" AND scope = ?");
                boxed.push(Box::new(normalize_scope(Some(sc))));
            }
            if let Some(sid) = scope_id_filter {
                sql.push_str(" AND scope_id = ?");
                boxed.push(Box::new(sid.to_string()));
            }
            sql.push_str(" ORDER BY bm25(memory_fts) LIMIT ?");
            boxed.push(Box::new((lim * 3) as i64));
            let refs: Vec<&dyn rusqlite::ToSql> = boxed.iter().map(|b| b.as_ref()).collect();

            if let Ok(mut stmt) = conn.prepare(&sql) {
                if let Ok(rows) = stmt.query_map(refs.as_slice(), |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, f64>(2)?,
                    ))
                }) {
                    for row in rows.flatten() {
                        let (entry_id, snippet, bm25_raw) = row;
                        let sim = ((-bm25_raw).clamp(0.0, 20.0) / 20.0) * 0.65 + 0.25;
                        merged.insert(entry_id, (sim, snippet, "fts5".to_string()));
                    }
                }
            }
        }

        // Path B: CJK / exact substring LIKE fallback for tokens FTS5 unicode61 might not split
        let mut like_sql = format!("SELECT {MEMORY_SELECT_COLS} FROM memory_entries WHERE 1=1");
        let mut like_params: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();
        if let Some(sc) = scope_filter {
            like_sql.push_str(" AND scope = ?");
            like_params.push(Box::new(normalize_scope(Some(sc))));
        }
        if let Some(sid) = scope_id_filter {
            like_sql.push_str(" AND scope_id = ?");
            like_params.push(Box::new(sid.to_string()));
        }
        let mut term_clauses = Vec::new();
        for term in &parsed.terms {
            let pat = format!("%{}%", escape_like_pattern(term));
            term_clauses.push(
                "(LOWER(title) LIKE LOWER(?) ESCAPE '!' OR LOWER(summary) LIKE LOWER(?) ESCAPE '!' OR LOWER(content) LIKE LOWER(?) ESCAPE '!' OR LOWER(tags_json) LIKE LOWER(?) ESCAPE '!')",
            );
            like_params.push(Box::new(pat.clone()));
            like_params.push(Box::new(pat.clone()));
            like_params.push(Box::new(pat.clone()));
            like_params.push(Box::new(pat));
        }
        if !term_clauses.is_empty() {
            like_sql.push_str(" AND (");
            like_sql.push_str(&term_clauses.join(" OR "));
            like_sql.push(')');
        }
        like_sql.push_str(" ORDER BY updated_at DESC LIMIT 200");

        let like_refs: Vec<&dyn rusqlite::ToSql> =
            like_params.iter().map(|b| b.as_ref()).collect();
        let mut entries_by_id: HashMap<String, MemoryEntryRecord> = HashMap::new();
        {
            let mut stmt = conn
                .prepare(&like_sql)
                .map_err(|e| MemoryOpError::Internal(format!("prepare like search: {e}")))?;
            let rows = stmt
                .query_map(like_refs.as_slice(), row_to_record)
                .map_err(|e| MemoryOpError::Internal(format!("query like search: {e}")))?;
            for row in rows {
                let rec = row.map_err(|e| MemoryOpError::Internal(format!("decode like row: {e}")))?;
                let (like_score, like_snippet) = score_like_entry(&rec, &parsed.terms);
                if like_score > 0.0 && !merged.contains_key(&rec.id) {
                    merged.insert(rec.id.clone(), (like_score, like_snippet, "like-cjk".to_string()));
                }
                entries_by_id.insert(rec.id.clone(), rec);
            }
        }

        // Hydrate any FTS5 hits not yet fetched during LIKE scan and compute hybrid score
        let mut scored_hits = Vec::new();
        for (entry_id, (base_score, snippet, match_type)) in merged {
            let entry = match entries_by_id.remove(&entry_id) {
                Some(rec) => rec,
                None => match get_memory_conn(&conn, &entry_id).map_err(MemoryOpError::Internal)? {
                    Some(rec) => rec,
                    None => continue,
                },
            };
            let imp_boost = (entry.importance as f64 / 10.0) * 0.18;
            let pin_boost = if entry.pinned { 0.14 } else { 0.0 };
            let age_days = ((now - entry.updated_at).max(0) as f64) / (DAY_MS as f64);
            let recency_boost = 0.08 * (-age_days / 30.0).exp();
            let final_score = (base_score + imp_boost + pin_boost + recency_boost).clamp(0.01, 1.0);
            scored_hits.push(ScoredMemoryHit {
                entry,
                score: (final_score * 1000.0).round() / 1000.0,
                snippet,
                match_type,
            });
        }

        scored_hits.sort_by(|a, b| {
            b.score
                .partial_cmp(&a.score)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| b.entry.updated_at.cmp(&a.entry.updated_at))
        });
        scored_hits.truncate(lim);

        if !scored_hits.is_empty() {
            let tx = conn
                .transaction()
                .map_err(|e| MemoryOpError::Internal(format!("begin recall update: {e}")))?;
            for hit in &mut scored_hits {
                tx.execute(
                    "UPDATE memory_entries SET access_count = access_count + 1, last_accessed_at = ?2 WHERE id = ?1",
                    params![hit.entry.id, now],
                )
                .map_err(|e| MemoryOpError::Internal(format!("update access_count: {e}")))?;
                hit.entry.access_count += 1;
                hit.entry.last_accessed_at = Some(now);
            }
            tx.commit()
                .map_err(|e| MemoryOpError::Internal(format!("commit recall update: {e}")))?;
        }

        Ok(scored_hits)
    }

    pub fn consolidate_memories(
        &self,
        scope: Option<&str>,
        scope_id: Option<&str>,
    ) -> Result<ConsolidationResult, MemoryOpError> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
        let mut sql = format!("SELECT {MEMORY_SELECT_COLS} FROM memory_entries WHERE 1=1");
        let mut boxed: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();
        if let Some(sc) = scope.map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
            sql.push_str(" AND scope = ?");
            boxed.push(Box::new(normalize_scope(Some(sc))));
        }
        if let Some(sid) = scope_id.map(str::trim).filter(|s| !s.is_empty()) {
            sql.push_str(" AND scope_id = ?");
            boxed.push(Box::new(sid.to_string()));
        }
        sql.push_str(" ORDER BY pinned DESC, importance DESC, updated_at DESC");
        let refs: Vec<&dyn rusqlite::ToSql> = boxed.iter().map(|b| b.as_ref()).collect();
        let all: Vec<MemoryEntryRecord> = {
            let mut stmt = conn
                .prepare(&sql)
                .map_err(|e| MemoryOpError::Internal(format!("prepare consolidate: {e}")))?;
            let list = stmt
                .query_map(refs.as_slice(), row_to_record)
                .map_err(|e| MemoryOpError::Internal(format!("query consolidate: {e}")))?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| MemoryOpError::Internal(format!("collect consolidate: {e}")))?;
            list
        };
        let scanned = all.len();
        let mut groups: HashMap<String, Vec<MemoryEntryRecord>> = HashMap::new();
        for rec in all {
            let sid = rec.scope_id.as_deref().unwrap_or("");
            let key = format!(
                "{}|{}|{}",
                rec.scope,
                sid,
                normalize_dedup_key(&rec.title, &rec.content)
            );
            groups.entry(key).or_default().push(rec);
        }

        let mut merged_removed = 0usize;
        let tx = conn
            .transaction()
            .map_err(|e| MemoryOpError::Internal(format!("begin consolidate tx: {e}")))?;
        for (_, mut group) in groups {
            if group.len() <= 1 {
                continue;
            }
            let survivor = group.remove(0);
            let mut tag_set: Vec<String> = survivor.tags.clone();
            for dup in &group {
                for t in &dup.tags {
                    if !tag_set.iter().any(|x| x.eq_ignore_ascii_case(t)) {
                        tag_set.push(t.clone());
                    }
                }
                sync_fts_delete(&tx, &dup.id).map_err(MemoryOpError::Internal)?;
                tx.execute("DELETE FROM memory_entries WHERE id = ?1", params![dup.id])
                    .map_err(|e| MemoryOpError::Internal(format!("delete dup: {e}")))?;
                merged_removed += 1;
            }
            if tag_set.len() != survivor.tags.len() {
                let tags_json = serde_json::to_string(&tag_set).unwrap_or_else(|_| "[]".into());
                tx.execute(
                    "UPDATE memory_entries SET tags_json = ?2 WHERE id = ?1",
                    params![survivor.id, tags_json],
                )
                .map_err(|e| MemoryOpError::Internal(format!("merge tags: {e}")))?;
                sync_fts_delete(&tx, &survivor.id).map_err(MemoryOpError::Internal)?;
                sync_fts_insert(
                    &tx,
                    &survivor.id,
                    &survivor.scope,
                    survivor.scope_id.as_deref().unwrap_or(""),
                    &survivor.title,
                    &survivor.summary,
                    &survivor.content,
                    &tag_set.join(" "),
                )
                .map_err(MemoryOpError::Internal)?;
            }
        }
        tx.commit()
            .map_err(|e| MemoryOpError::Internal(format!("commit consolidate: {e}")))?;

        let remaining = scanned.saturating_sub(merged_removed);
        Ok(ConsolidationResult {
            scanned,
            merged_removed,
            remaining,
        })
    }

    pub fn export_markdown(&self, scope: Option<&str>) -> Result<String, MemoryOpError> {
        let entries = self.list_memories(scope, None, None, Some(1000))?;
        let mut out = String::from("# MateOne Long-Term Memory Export\n\n");
        for e in entries {
            out.push_str(&format!("## [{}] {}\n", e.scope, e.title));
            out.push_str(&format!("importance: {}\n", e.importance));
            out.push_str(&format!("category: {}\n", e.category));
            if let Some(sid) = e.scope_id.as_deref().filter(|s| !s.is_empty()) {
                out.push_str(&format!("scopeId: {}\n", sid));
            }
            if e.pinned {
                out.push_str("pinned: true\n");
            }
            if !e.tags.is_empty() {
                out.push_str(&format!("tags: {}\n", e.tags.join(", ")));
            }
            out.push('\n');
            out.push_str(e.content.trim());
            out.push_str("\n\n");
        }
        Ok(out)
    }

    pub fn import_markdown(
        &self,
        default_scope: Option<&str>,
        default_scope_id: Option<&str>,
        markdown: &str,
    ) -> Result<Vec<MemoryEntryRecord>, MemoryOpError> {
        let mut sections: Vec<CreateMemoryInput> = Vec::new();
        let mut cur_scope: Option<String> = None;
        let mut cur_scope_id: Option<String> = default_scope_id.map(ToOwned::to_owned);
        let mut cur_category: Option<String> = None;
        let mut cur_title: Option<String> = None;
        let mut cur_importance: Option<i32> = None;
        let mut cur_pinned: Option<bool> = None;
        let mut cur_tags: Vec<String> = Vec::new();
        let mut body_lines: Vec<String> = Vec::new();
        let mut in_headers = false;

        let flush = |sections: &mut Vec<CreateMemoryInput>,
                     cur_scope: &mut Option<String>,
                     cur_scope_id: &mut Option<String>,
                     cur_category: &mut Option<String>,
                     cur_title: &mut Option<String>,
                     cur_importance: &mut Option<i32>,
                     cur_pinned: &mut Option<bool>,
                     cur_tags: &mut Vec<String>,
                     body_lines: &mut Vec<String>| {
            if let Some(title) = cur_title.take() {
                let body = body_lines.join("\n").trim().to_string();
                if !title.trim().is_empty() && !body.is_empty() {
                    sections.push(CreateMemoryInput {
                        id: None,
                        scope: cur_scope.take().or_else(|| default_scope.map(ToOwned::to_owned)),
                        scope_id: cur_scope_id.take().or_else(|| default_scope_id.map(ToOwned::to_owned)),
                        category: cur_category.take(),
                        title,
                        content: body,
                        summary: None,
                        tags: if cur_tags.is_empty() {
                            None
                        } else {
                            Some(std::mem::take(cur_tags))
                        },
                        tags_json: None,
                        importance: cur_importance.take(),
                        pinned: cur_pinned.take(),
                        source_session_id: None,
                        ..Default::default()
                    });
                }
            }
            cur_tags.clear();
            body_lines.clear();
            *cur_scope_id = default_scope_id.map(ToOwned::to_owned);
        };

        for line in markdown.lines() {
            let trimmed = line.trim();
            if let Some(rest) = trimmed.strip_prefix("## ") {
                flush(
                    &mut sections,
                    &mut cur_scope,
                    &mut cur_scope_id,
                    &mut cur_category,
                    &mut cur_title,
                    &mut cur_importance,
                    &mut cur_pinned,
                    &mut cur_tags,
                    &mut body_lines,
                );
                let rest = rest.trim();
                if let Some(after_open) = rest.strip_prefix('[') {
                    if let Some((sc, title)) = after_open.split_once(']') {
                        cur_scope = Some(sc.trim().to_string());
                        cur_title = Some(title.trim().to_string());
                    } else {
                        cur_title = Some(rest.to_string());
                    }
                } else {
                    cur_title = Some(rest.to_string());
                }
                in_headers = true;
                continue;
            }
            if cur_title.is_none() {
                continue;
            }
            if in_headers {
                if trimmed.is_empty() {
                    in_headers = false;
                    continue;
                }
                if let Some(v) = trimmed.strip_prefix("importance:") {
                    if let Ok(n) = v.trim().parse::<i32>() {
                        cur_importance = Some(n);
                    }
                    continue;
                }
                if let Some(v) = trimmed.strip_prefix("category:") {
                    cur_category = Some(v.trim().to_string());
                    continue;
                }
                if let Some(v) = trimmed.strip_prefix("scopeId:") {
                    cur_scope_id = Some(v.trim().to_string());
                    continue;
                }
                if let Some(v) = trimmed.strip_prefix("pinned:") {
                    cur_pinned = Some(v.trim().eq_ignore_ascii_case("true"));
                    continue;
                }
                if let Some(v) = trimmed.strip_prefix("tags:") {
                    cur_tags = v
                        .split(',')
                        .map(|t| t.trim().to_string())
                        .filter(|t| !t.is_empty())
                        .collect();
                    continue;
                }
                in_headers = false;
            }
            body_lines.push(line.to_string());
        }
        flush(
            &mut sections,
            &mut cur_scope,
            &mut cur_scope_id,
            &mut cur_category,
            &mut cur_title,
            &mut cur_importance,
            &mut cur_pinned,
            &mut cur_tags,
            &mut body_lines,
        );

        let mut created = Vec::new();
        for item in sections {
            created.push(self.create_memory(item)?.entry);
        }
        Ok(created)
    }

    pub fn stats(&self) -> Result<MemoryStats, MemoryOpError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
        let journal_mode: String = conn
            .query_row("PRAGMA journal_mode", [], |r| r.get(0))
            .unwrap_or_else(|_| "wal".to_string());
        let total_entries: i64 = conn
            .query_row("SELECT COUNT(*) FROM memory_entries", [], |r| r.get(0))
            .unwrap_or(0);
        let edge_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM memory_edges", [], |r| r.get(0))
            .unwrap_or(0);
        let fts_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM memory_fts", [], |r| r.get(0))
            .unwrap_or(-1);

        let mut by_scope = BTreeMap::new();
        if let Ok(mut stmt) = conn.prepare("SELECT scope, COUNT(*) FROM memory_entries GROUP BY scope") {
            if let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))) {
                for row in rows.flatten() {
                    by_scope.insert(row.0, row.1.max(0) as usize);
                }
            }
        }

        let pending_review_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM memory_entries WHERE status = 'pending_review'",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let vault_dir = self.vault_dir();
        let vault_file_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM memory_entries WHERE vault_path != ''",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let db_size_bytes = fs::metadata(&self.db_path).map(|m| m.len()).unwrap_or(0);
        let snapshot = build_index_snapshot_conn(&conn, None).map_err(MemoryOpError::Internal)?;

        Ok(MemoryStats {
            engine: "sqlite-fts5-wal-ppr".to_string(),
            db_path: self.db_path.display().to_string(),
            db_size_bytes,
            journal_mode: journal_mode.to_uppercase(),
            fts_enabled: fts_count >= 0,
            total_entries: total_entries.max(0) as usize,
            edge_count: edge_count.max(0) as usize,
            by_scope,
            index_bytes: snapshot.bytes,
            index_soft_limit_bytes: INDEX_SOFT_LIMIT_BYTES,
            index_hard_limit_bytes: INDEX_HARD_LIMIT_BYTES,
            budget_status: snapshot.status,
            vault_dir: vault_dir.display().to_string(),
            vault_file_count: vault_file_count.max(0) as usize,
            pending_review_count: pending_review_count.max(0) as usize,
        })
    }

    pub fn list_scopes(&self) -> Result<Vec<MemoryScopeInfo>, MemoryOpError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
        let mut stmt = conn
            .prepare(
                "SELECT scope, scope_id, COUNT(*), MAX(updated_at)
                 FROM memory_entries GROUP BY scope, scope_id
                 ORDER BY CASE scope WHEN 'user' THEN 0 WHEN 'project' THEN 1 WHEN 'companion' THEN 2 ELSE 3 END, MAX(updated_at) DESC",
            )
            .map_err(|e| MemoryOpError::Internal(format!("prepare list_scopes: {e}")))?;
        let rows = stmt
            .query_map([], |r| {
                let scope: String = r.get(0)?;
                let sid: String = r.get(1)?;
                let count: i64 = r.get(2)?;
                let updated_at: i64 = r.get(3)?;
                let scope_id = if sid.is_empty() { None } else { Some(sid.clone()) };
                let label = match (scope.as_str(), scope_id.as_deref()) {
                    ("user", _) => "About You (Account)".to_string(),
                    (_, Some(id)) => format!("{scope}: {id}"),
                    _ => scope.clone(),
                };
                Ok(MemoryScopeInfo {
                    scope,
                    scope_id,
                    label,
                    count: count.max(0) as usize,
                    updated_at,
                })
            })
            .map_err(|e| MemoryOpError::Internal(format!("query list_scopes: {e}")))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| MemoryOpError::Internal(format!("decode scope row: {e}")))?);
        }
        Ok(out)
    }

    pub fn build_index_snapshot(
        &self,
        scope_id: Option<&str>,
    ) -> Result<MemoryIndexSnapshot, MemoryOpError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
        build_index_snapshot_conn(&conn, scope_id).map_err(MemoryOpError::Internal)
    }

    pub fn list_edges(&self, memory_id: Option<&str>) -> Result<Vec<MemoryEdgeRecord>, MemoryOpError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
        let mut sql = String::from(
            "SELECT id, source_id, target_id, relation, weight, created_at FROM memory_edges",
        );
        let mut boxed: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();
        if let Some(mid) = memory_id.map(str::trim).filter(|s| !s.is_empty()) {
            sql.push_str(" WHERE source_id = ? OR target_id = ?");
            boxed.push(Box::new(mid.to_string()));
            boxed.push(Box::new(mid.to_string()));
        }
        sql.push_str(" ORDER BY created_at DESC LIMIT 200");
        let refs: Vec<&dyn rusqlite::ToSql> = boxed.iter().map(|b| b.as_ref()).collect();
        let mut stmt = conn
            .prepare(&sql)
            .map_err(|e| MemoryOpError::Internal(format!("prepare list_edges: {e}")))?;
        let rows = stmt
            .query_map(refs.as_slice(), |r| {
                Ok(MemoryEdgeRecord {
                    id: r.get(0)?,
                    source_id: r.get(1)?,
                    target_id: r.get(2)?,
                    relation: r.get(3)?,
                    weight: r.get(4)?,
                    created_at: r.get(5)?,
                })
            })
            .map_err(|e| MemoryOpError::Internal(format!("query list_edges: {e}")))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| MemoryOpError::Internal(format!("decode edge row: {e}")))?);
        }
        Ok(out)
    }

    pub fn create_edge(&self, input: LinkMemoryInput) -> Result<MemoryEdgeRecord, MemoryOpError> {
        let source = input.source_id.trim().to_string();
        let target = input.target_id.trim().to_string();
        if source.is_empty() || target.is_empty() || source == target {
            return Err(MemoryOpError::BadRequest(
                "distinct sourceId and targetId are required".into(),
            ));
        }
        let relation = match input.relation.as_deref().map(str::trim).unwrap_or("relates_to") {
            "relates_to" | "supersedes" | "derived_from" | "contradicts" => {
                input.relation.unwrap_or_else(|| "relates_to".into())
            }
            _ => "relates_to".to_string(),
        };
        let weight = input.weight.unwrap_or(1.0).clamp(0.1, 10.0);
        let id = format!("edge_{}", Uuid::new_v4().simple());
        let now = Utc::now().timestamp_millis();

        let conn = self
            .conn
            .lock()
            .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
        if get_memory_conn(&conn, &source)
            .map_err(MemoryOpError::Internal)?
            .is_none()
            || get_memory_conn(&conn, &target)
                .map_err(MemoryOpError::Internal)?
                .is_none()
        {
            return Err(MemoryOpError::NotFound(
                "source or target memory entry not found".into(),
            ));
        }

        conn.execute(
            "INSERT INTO memory_edges (id, source_id, target_id, relation, weight, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, source, target, relation, weight, now],
        )
        .map_err(|e| MemoryOpError::Internal(format!("insert edge failed: {e}")))?;

        Ok(MemoryEdgeRecord {
            id,
            source_id: source,
            target_id: target,
            relation,
            weight,
            created_at: now,
        })
    }

    pub fn delete_edge(&self, id: &str) -> Result<bool, MemoryOpError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
        let affected = conn
            .execute("DELETE FROM memory_edges WHERE id = ?1", params![id])
            .map_err(|e| MemoryOpError::Internal(format!("delete edge failed: {e}")))?;
        Ok(affected > 0)
    }

    pub fn promote_to_organization(
        &self,
        id: &str,
        org_scope_id: Option<&str>,
    ) -> Result<MemoryEntryRecord, MemoryOpError> {
        let source = self
            .get_memory(id)?
            .ok_or_else(|| MemoryOpError::NotFound(format!("memory not found: {id}")))?;
        let target_scope_id = org_scope_id
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("org-default")
            .to_string();
        if source.scope == "organization" {
            return Ok(source);
        }

        let target_hash = compute_content_hash(
            "organization",
            &target_scope_id,
            &source.title,
            &source.content,
        );
        {
            let conn = self
                .conn
                .lock()
                .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
            let existing_id: Option<String> = conn
                .query_row(
                    "SELECT id FROM memory_entries WHERE scope = 'organization' AND content_hash = ?1 LIMIT 1",
                    params![target_hash],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| MemoryOpError::Internal(format!("lookup promoted memory: {e}")))?;
            if let Some(eid) = existing_id {
                if let Some(found) = get_memory_conn(&conn, &eid).map_err(MemoryOpError::Internal)? {
                    return Ok(found);
                }
            }
        }

        let mut tags = source.tags.clone();
        if !tags.iter().any(|t| t.eq_ignore_ascii_case("shared-org")) {
            tags.push("shared-org".to_string());
        }
        let created = self.create_memory(CreateMemoryInput {
            id: None,
            scope: Some("organization".to_string()),
            scope_id: Some(target_scope_id),
            category: Some(source.category),
            title: source.title,
            content: source.content,
            summary: Some(source.summary),
            tags: Some(tags),
            tags_json: None,
            importance: Some(source.importance.max(7)),
            pinned: Some(source.pinned),
            source_session_id: source.source_session_id,
            entity_type: Some(source.entity_type),
            entity_ref: if source.entity_ref.is_empty() { None } else { Some(source.entity_ref) },
            status: Some("active".to_string()),
            confidence: Some(source.confidence),
            half_life_days: Some(source.half_life_days),
            supersedes_id: None,
        })?;
        Ok(created.entry)
    }

    pub fn sync_organization_memories(
        &self,
        items: &[CreateMemoryInput],
    ) -> Result<OrgSyncResult, MemoryOpError> {
        let mut imported = 0usize;
        let mut skipped_existing = 0usize;
        let mut seen_hashes = std::collections::HashSet::new();

        for item in items {
            let title = item.title.trim();
            let content = item.content.trim();
            if title.is_empty() || content.is_empty() {
                continue;
            }
            let scope_id = item
                .scope_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("org-default");
            let hash = compute_content_hash("organization", scope_id, title, content);
            if !seen_hashes.insert(hash.clone()) {
                skipped_existing += 1;
                continue;
            }
            let exists = {
                let conn = self
                    .conn
                    .lock()
                    .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
                let found: Option<i64> = conn
                    .query_row(
                        "SELECT 1 FROM memory_entries WHERE scope = 'organization' AND content_hash = ?1 LIMIT 1",
                        params![hash],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(|e| MemoryOpError::Internal(format!("check org sync hash: {e}")))?;
                found.is_some()
            };
            if exists {
                skipped_existing += 1;
                continue;
            }
            let mut tags = item.tags.clone().unwrap_or_default();
            if !tags.iter().any(|t| t.eq_ignore_ascii_case("shared-org")) {
                tags.push("shared-org".to_string());
            }
            self.create_memory(CreateMemoryInput {
                id: None,
                scope: Some("organization".to_string()),
                scope_id: Some(scope_id.to_string()),
                category: item.category.clone(),
                title: title.to_string(),
                content: content.to_string(),
                summary: item.summary.clone(),
                tags: Some(tags),
                tags_json: None,
                importance: item.importance.or(Some(8)),
                pinned: item.pinned.or(Some(true)),
                source_session_id: item.source_session_id.clone(),
                entity_type: item.entity_type.clone(),
                entity_ref: item.entity_ref.clone(),
                status: item.status.clone(),
                confidence: item.confidence,
                half_life_days: item.half_life_days,
                supersedes_id: item.supersedes_id.clone(),
            })?;
            imported += 1;
        }

        let total_org: usize = {
            let conn = self
                .conn
                .lock()
                .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
            let count: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM memory_entries WHERE scope = 'organization'",
                    [],
                    |r| r.get(0),
                )
                .map_err(|e| MemoryOpError::Internal(format!("count org memories: {e}")))?;
            count.max(0) as usize
        };
        Ok(OrgSyncResult {
            imported,
            skipped_existing,
            total_org,
        })
    }

    pub fn sync_vault(&self) -> Result<VaultSyncReport, MemoryOpError> {
        let vault_dir = self.vault_dir();
        ensure_vault_layout(&vault_dir).map_err(MemoryOpError::Internal)?;
        let mut report = VaultSyncReport {
            vault_dir: vault_dir.display().to_string(),
            ..Default::default()
        };

        // 1. Export SQLite entries missing on disk
        let db_entries = self.list_memories(None, None, None, Some(1000))?;
        let mut path_index: HashMap<String, (String, i64)> = HashMap::with_capacity(db_entries.len());
        let mut id_index: HashMap<String, i64> = HashMap::with_capacity(db_entries.len());
        let mut path_updates: Vec<(String, String)> = Vec::new();
        for entry in db_entries {
            let needs_write = entry.vault_path.trim().is_empty()
                || !vault_dir.join(entry.vault_path.trim()).is_file();
            let mut cur_path = entry.vault_path.clone();
            if needs_write {
                let (rel_path, redactions) =
                    write_entry_to_vault(&vault_dir, &entry).map_err(MemoryOpError::Internal)?;
                report.dlp_redactions += redactions;
                report.exported_files += 1;
                if entry.vault_path != rel_path {
                    cur_path = rel_path.clone();
                    path_updates.push((entry.id.clone(), rel_path));
                }
            }
            if !cur_path.trim().is_empty() {
                path_index.insert(cur_path.trim().to_string(), (entry.id.clone(), entry.updated_at));
            }
            id_index.insert(entry.id, entry.updated_at);
        }
        if !path_updates.is_empty() {
            let mut conn = self
                .conn
                .lock()
                .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
            let tx = conn
                .transaction()
                .map_err(|e| MemoryOpError::Internal(e.to_string()))?;
            for (id, rel_path) in path_updates {
                let _ = tx.execute(
                    "UPDATE memory_entries SET vault_path = ?2 WHERE id = ?1",
                    params![id, rel_path],
                );
            }
            tx.commit()
                .map_err(|e| MemoryOpError::Internal(e.to_string()))?;
        }

        // 2. Incremental mtime stat fast-path: skip reading unchanged Markdown files completely
        let md_files = walk_vault_markdown_files(&vault_dir);
        for (rel_path, full_path) in md_files {
            let file_mtime_ms = fs::metadata(&full_path)
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);
            if let Some((_, known_updated_at)) = path_index.get(&rel_path) {
                if file_mtime_ms <= *known_updated_at + 1000 {
                    continue;
                }
            }

            let Ok(raw) = fs::read_to_string(&full_path) else {
                continue;
            };
            let Some(parsed) = parse_vault_markdown(&rel_path, &raw) else {
                continue;
            };
            let (clean_content, n_red) = redact_vault_secrets(&parsed.content);
            report.dlp_redactions += n_red;

            let existing_id = parsed
                .id
                .as_deref()
                .filter(|pid| id_index.contains_key(*pid))
                .map(ToOwned::to_owned)
                .or_else(|| path_index.get(&rel_path).map(|(eid, _)| eid.clone()));

            if let Some(eid) = existing_id {
                if let Some(cur) = self.get_memory(&eid)? {
                    let content_differs = cur.content.trim() != clean_content.trim()
                        || cur.title.trim() != parsed.title.trim();
                    if content_differs && file_mtime_ms > cur.updated_at + 1000 {
                        let _ = self.update_memory(
                            &eid,
                            UpdateMemoryInput {
                                title: Some(parsed.title),
                                content: Some(clean_content),
                                summary: parsed.summary,
                                tags: if parsed.tags.is_empty() {
                                    None
                                } else {
                                    Some(parsed.tags)
                                },
                                entity_type: Some(parsed.entity_type),
                                entity_ref: if parsed.entity_ref.is_empty() {
                                    None
                                } else {
                                    Some(parsed.entity_ref)
                                },
                                status: Some(parsed.status),
                                confidence: parsed.confidence,
                                half_life_days: parsed.half_life_days,
                                pinned: parsed.pinned,
                                ..Default::default()
                            },
                        )?;
                        report.updated_from_vault += 1;
                    }
                }
            } else {
                let new_id = parsed
                    .id
                    .unwrap_or_else(|| format!("mem_{}", Uuid::new_v4().simple()));
                let created = self.create_memory(CreateMemoryInput {
                    id: Some(new_id),
                    scope: Some(parsed.scope),
                    scope_id: parsed.scope_id,
                    category: Some("reference".to_string()),
                    title: parsed.title,
                    content: clean_content,
                    summary: parsed.summary,
                    tags: if parsed.tags.is_empty() {
                        None
                    } else {
                        Some(parsed.tags)
                    },
                    importance: Some(7),
                    pinned: parsed.pinned,
                    entity_type: Some(parsed.entity_type),
                    entity_ref: if parsed.entity_ref.is_empty() {
                        None
                    } else {
                        Some(parsed.entity_ref)
                    },
                    status: Some(parsed.status),
                    confidence: parsed.confidence,
                    half_life_days: parsed.half_life_days,
                    ..Default::default()
                })?;
                let conn = self
                    .conn
                    .lock()
                    .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
                let _ = conn.execute(
                    "UPDATE memory_entries SET vault_path = ?2 WHERE id = ?1",
                    params![created.entry.id, rel_path],
                );
                report.imported_files += 1;
            }
        }

        // 3. Batch O(N + W) [[wikilink]] edge rebuild in a single transaction
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
        report.wikilinks_synced =
            sync_all_wikilinks_batch_conn(&mut conn).map_err(MemoryOpError::Internal)?;

        Ok(report)
    }

    pub fn get_vault_graph(
        &self,
        seed_id: Option<&str>,
    ) -> Result<VaultGraphResponse, MemoryOpError> {
        let now = Utc::now().timestamp_millis();
        struct LightGraphRow {
            id: String,
            title: String,
            entity_type: String,
            entity_ref: String,
            scope: String,
            status: String,
            vault_path: String,
            pinned: bool,
            confidence: f64,
            verified_count: i64,
            access_count: i64,
            importance: i32,
            injected_count: i64,
            helped_count: i64,
            half_life_days: f64,
            last_accessed_at: Option<i64>,
            created_at: i64,
            updated_at: i64,
        }

        let (rows, edges): (Vec<LightGraphRow>, Vec<MemoryEdgeRecord>) = {
            let conn = self
                .conn
                .lock()
                .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
            let mut stmt = conn
                .prepare(
                    "SELECT id, title, entity_type, entity_ref, scope, status, vault_path,
                            pinned, confidence, verified_count, access_count, importance,
                            injected_count, helped_count, half_life_days,
                            last_accessed_at, created_at, updated_at
                     FROM memory_entries
                     WHERE status NOT IN ('archived', 'superseded')
                     ORDER BY pinned DESC, importance DESC, updated_at DESC
                     LIMIT 1000",
                )
                .map_err(|e| MemoryOpError::Internal(format!("prepare vault graph: {e}")))?;
            let node_rows = stmt
                .query_map([], |r| {
                    Ok(LightGraphRow {
                        id: r.get(0)?,
                        title: r.get(1)?,
                        entity_type: r.get(2)?,
                        entity_ref: r.get(3)?,
                        scope: r.get(4)?,
                        status: r.get(5)?,
                        vault_path: r.get(6)?,
                        pinned: r.get::<_, i64>(7)? != 0,
                        confidence: r.get(8)?,
                        verified_count: r.get(9)?,
                        access_count: r.get(10)?,
                        importance: r.get(11)?,
                        injected_count: r.get(12)?,
                        helped_count: r.get(13)?,
                        half_life_days: r.get(14)?,
                        last_accessed_at: r.get(15)?,
                        created_at: r.get(16)?,
                        updated_at: r.get(17)?,
                    })
                })
                .map_err(|e| MemoryOpError::Internal(format!("query vault graph: {e}")))?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| MemoryOpError::Internal(format!("collect vault graph: {e}")))?;
            drop(stmt);

            let mut estmt = conn
                .prepare(
                    "SELECT id, source_id, target_id, relation, weight, created_at
                     FROM memory_edges ORDER BY created_at DESC LIMIT 2000",
                )
                .map_err(|e| MemoryOpError::Internal(format!("prepare graph edges: {e}")))?;
            let edge_rows = estmt
                .query_map([], |r| {
                    Ok(MemoryEdgeRecord {
                        id: r.get(0)?,
                        source_id: r.get(1)?,
                        target_id: r.get(2)?,
                        relation: r.get(3)?,
                        weight: r.get(4)?,
                        created_at: r.get(5)?,
                    })
                })
                .map_err(|e| MemoryOpError::Internal(format!("query graph edges: {e}")))?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| MemoryOpError::Internal(format!("collect graph edges: {e}")))?;
            (node_rows, edge_rows)
        };

        let node_ids: Vec<String> = rows.iter().map(|e| e.id.clone()).collect();
        let seed_vec: Vec<String> = seed_id
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| vec![s.to_string()])
            .unwrap_or_default();
        let ppr = compute_ppr(&node_ids, &edges, &seed_vec);

        let nodes = rows
            .into_iter()
            .map(|e| {
                let last_ref = e.last_accessed_at.unwrap_or(e.updated_at).max(e.created_at);
                let actr = compute_actr_from_fields(
                    last_ref,
                    e.half_life_days,
                    e.verified_count,
                    e.access_count,
                    e.importance,
                    e.pinned,
                    now,
                );
                let util = compute_beta_utility_from_counts(e.helped_count, e.injected_count);
                let ppr_score = *ppr.get(&e.id).unwrap_or(&0.0);
                VaultGraphNode {
                    id: e.id,
                    title: e.title,
                    entity_type: e.entity_type,
                    entity_ref: e.entity_ref,
                    scope: e.scope,
                    status: e.status,
                    vault_path: e.vault_path,
                    pinned: e.pinned,
                    confidence: e.confidence,
                    verified_count: e.verified_count,
                    actr_activation: (actr * 1000.0).round() / 1000.0,
                    beta_utility: (util * 1000.0).round() / 1000.0,
                    ppr_score,
                }
            })
            .collect();

        Ok(VaultGraphResponse {
            nodes,
            edges,
            seed_id: seed_vec.into_iter().next(),
        })
    }

    pub fn hybrid_retrieve(
        &self,
        input: HybridRetrieveInput,
    ) -> Result<HybridRetrieveResponse, MemoryOpError> {
        let now = Utc::now().timestamp_millis();
        let budget = input.budget_bytes.unwrap_or(8192);
        let lambda = input.mmr_lambda.unwrap_or(0.70);
        let limit = input.limit.unwrap_or(12).clamp(1, 50);

        let all = self.list_memories(
            input.scope.as_deref(),
            input.scope_id.as_deref(),
            None,
            Some(500),
        )?;
        let active: Vec<MemoryEntryRecord> = all
            .into_iter()
            .filter(|e| e.status == "active")
            .collect();
        if active.is_empty() {
            return Ok(HybridRetrieveResponse {
                hits: Vec::new(),
                packed_l1_count: 0,
                packed_l0_count: 0,
                dropped_count: 0,
                used_bytes: 0,
                budget_bytes: budget,
                context_markdown: String::new(),
            });
        }

        let edges = self.list_edges(None)?;
        let node_ids: Vec<String> = active.iter().map(|e| e.id.clone()).collect();

        let mut seeds: Vec<String> = input
            .seed_ids
            .iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        for eref in &input.entity_refs {
            let trimmed = eref.trim().to_lowercase();
            if trimmed.is_empty() {
                continue;
            }
            for e in &active {
                if (!e.entity_ref.is_empty() && e.entity_ref.to_lowercase() == trimmed)
                    || e.title.to_lowercase().contains(&trimmed)
                {
                    if !seeds.contains(&e.id) {
                        seeds.push(e.id.clone());
                    }
                }
            }
        }

        let mut bm25_map: HashMap<String, (f64, String)> = HashMap::new();
        if !input.query.trim().is_empty() {
            if let Ok(hits) = self.search_memories(
                &input.query,
                input.scope.as_deref(),
                input.scope_id.as_deref(),
                30,
            ) {
                for h in hits {
                    bm25_map.insert(h.entry.id, (h.score, h.snippet));
                }
            }
        }

        if seeds.is_empty() {
            if let Some((top_id, _)) = bm25_map
                .iter()
                .max_by(|a, b| a.1 .0.partial_cmp(&b.1 .0).unwrap_or(std::cmp::Ordering::Equal))
            {
                seeds.push(top_id.clone());
            }
        }
        let ppr_map = compute_ppr(&node_ids, &edges, &seeds);

        let query_vec = if input.query.trim().is_empty() {
            None
        } else {
            Some(FeatureVec::from_text_capped(&input.query, 256))
        };

        let mut candidates = Vec::with_capacity(active.len());
        for entry in active {
            let (bm25, snippet) = bm25_map
                .get(&entry.id)
                .cloned()
                .unwrap_or_else(|| (0.0, entry.summary.clone()));
            let semantic = match &query_vec {
                None => 0.0,
                Some(qv) => {
                    let doc_text = format!(
                        "{} {} {} {}",
                        entry.title,
                        entry.summary,
                        entry.tags.join(" "),
                        entry.content
                    );
                    qv.cosine(&FeatureVec::from_text_capped(&doc_text, 1024))
                }
            };
            let ppr = *ppr_map.get(&entry.id).unwrap_or(&0.0);
            let actr = compute_actr_activation(&entry, now);
            let util = compute_beta_utility(&entry);
            let total = (bm25 * 0.34) + (semantic * 0.24) + (ppr * 0.24) + (actr * util * 0.32);
            if total <= 0.04 && !input.query.trim().is_empty() {
                continue;
            }
            candidates.push(CandidateScore {
                entry,
                bm25_score: bm25,
                semantic_score: semantic,
                ppr_score: ppr,
                actr_activation: actr,
                beta_utility: util,
                total_score: total,
                snippet,
            });
        }

        Ok(mmr_rerank_and_pack(candidates, lambda, budget, limit))
    }

    pub fn record_feedback(
        &self,
        id: &str,
        outcome: &str,
    ) -> Result<MemoryEntryRecord, MemoryOpError> {
        let now = Utc::now().timestamp_millis();
        let conn = self
            .conn
            .lock()
            .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
        let existing = get_memory_conn(&conn, id)
            .map_err(MemoryOpError::Internal)?
            .ok_or_else(|| MemoryOpError::NotFound(format!("memory not found: {id}")))?;

        match outcome.trim().to_ascii_lowercase().as_str() {
            "verified" => {
                let next_half_life = (existing.half_life_days * 1.15).min(180.0);
                let next_conf = (existing.confidence + 0.02).min(0.99);
                conn.execute(
                    "UPDATE memory_entries
                     SET verified_count = verified_count + 1,
                         helped_count = helped_count + 1,
                         injected_count = injected_count + 1,
                         confidence = ?2,
                         half_life_days = ?3,
                         last_accessed_at = ?4,
                         updated_at = ?4
                     WHERE id = ?1",
                    params![id, next_conf, next_half_life, now],
                )
                .map_err(|e| MemoryOpError::Internal(e.to_string()))?;
            }
            "helped" => {
                conn.execute(
                    "UPDATE memory_entries
                     SET helped_count = helped_count + 1,
                         injected_count = injected_count + 1,
                         last_accessed_at = ?2
                     WHERE id = ?1",
                    params![id, now],
                )
                .map_err(|e| MemoryOpError::Internal(e.to_string()))?;
            }
            "injected" => {
                conn.execute(
                    "UPDATE memory_entries
                     SET injected_count = injected_count + 1,
                         last_accessed_at = ?2
                     WHERE id = ?1",
                    params![id, now],
                )
                .map_err(|e| MemoryOpError::Internal(e.to_string()))?;
            }
            "dismissed" => {
                let next_conf = (existing.confidence - 0.05).max(0.10);
                conn.execute(
                    "UPDATE memory_entries
                     SET injected_count = injected_count + 1,
                         confidence = ?2
                     WHERE id = ?1",
                    params![id, next_conf],
                )
                .map_err(|e| MemoryOpError::Internal(e.to_string()))?;
            }
            other => {
                return Err(MemoryOpError::BadRequest(format!(
                    "unsupported feedback outcome: {other}"
                )));
            }
        }
        let updated = get_memory_conn(&conn, id)
            .map_err(MemoryOpError::Internal)?
            .ok_or_else(|| MemoryOpError::Internal("feedback target missing".into()))?;
        let _ = write_entry_to_vault(&self.vault_dir(), &updated);
        Ok(updated)
    }

    pub fn evolve_entity_memory(
        &self,
        input: EvolveEntityInput,
    ) -> Result<EvolveEntityResult, MemoryOpError> {
        let entity_type = normalize_entity_type(Some(&input.entity_type));
        let entity_ref = input.entity_ref.trim().to_string();
        if entity_ref.is_empty() {
            return Err(MemoryOpError::BadRequest("entityRef is required".into()));
        }
        let (clean_content, n1) = redact_vault_secrets(&input.content);
        let (clean_summary, n2) = match input.summary.as_deref() {
            Some(s) if !s.trim().is_empty() => redact_vault_secrets(s),
            _ => (derive_summary(&clean_content), 0),
        };
        let dlp_redactions = n1 + n2;
        let risk = input
            .risk_level
            .as_deref()
            .unwrap_or("low")
            .trim()
            .to_ascii_lowercase();
        let scope = normalize_scope(input.scope.as_deref());

        let existing = {
            let conn = self
                .conn
                .lock()
                .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
            let id_opt: Option<String> = conn
                .query_row(
                    "SELECT id FROM memory_entries
                     WHERE entity_type = ?1 AND LOWER(entity_ref) = LOWER(?2) AND status = 'active'
                     ORDER BY updated_at DESC LIMIT 1",
                    params![entity_type, entity_ref],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| MemoryOpError::Internal(e.to_string()))?;
            match id_opt {
                Some(id) => get_memory_conn(&conn, &id).map_err(MemoryOpError::Internal)?,
                None => None,
            }
        };

        let mut merged_content = clean_content;
        if !input.linked_entities.is_empty() {
            let links_line = input
                .linked_entities
                .iter()
                .map(|l| format!("[[{}]]", l.trim()))
                .collect::<Vec<_>>()
                .join(" · ");
            if !merged_content.contains(&links_line) {
                merged_content.push_str(&format!("\n\n## 关联节点\n{links_line}"));
            }
        }

        match existing {
            None => {
                let created = self.create_memory(CreateMemoryInput {
                    scope: Some(scope),
                    scope_id: input.scope_id,
                    category: Some("reference".to_string()),
                    title: input.title,
                    content: merged_content,
                    summary: Some(clean_summary),
                    tags: Some(input.tags),
                    importance: Some(7),
                    pinned: Some(matches!(entity_type.as_str(), "ssh_host" | "database")),
                    source_session_id: input.source_session_id,
                    entity_type: Some(entity_type),
                    entity_ref: Some(entity_ref),
                    status: Some("active".to_string()),
                    confidence: Some(0.85),
                    half_life_days: Some(45.0),
                    ..Default::default()
                })?;
                Ok(EvolveEntityResult {
                    action: "created".to_string(),
                    entry: created.entry,
                    target_id: None,
                    dlp_redactions,
                })
            }
            Some(cur) if risk == "high" => {
                let candidate = self.create_memory(CreateMemoryInput {
                    scope: Some(cur.scope.clone()),
                    scope_id: cur.scope_id.clone(),
                    category: Some(cur.category.clone()),
                    title: format!("[待确认演化] {}", input.title),
                    content: merged_content,
                    summary: Some(clean_summary),
                    tags: Some(
                        cur.tags
                            .iter()
                            .chain(input.tags.iter())
                            .cloned()
                            .chain(std::iter::once("supersedes-candidate".to_string()))
                            .collect(),
                    ),
                    importance: Some(cur.importance),
                    pinned: Some(false),
                    source_session_id: input.source_session_id,
                    entity_type: Some(entity_type),
                    entity_ref: Some(entity_ref),
                    status: Some("pending_review".to_string()),
                    confidence: Some(0.75),
                    half_life_days: Some(14.0),
                    supersedes_id: Some(cur.id.clone()),
                    ..Default::default()
                })?;
                let _ = self.create_edge(LinkMemoryInput {
                    source_id: candidate.entry.id.clone(),
                    target_id: cur.id.clone(),
                    relation: Some("contradicts".to_string()),
                    weight: Some(1.5),
                });
                Ok(EvolveEntityResult {
                    action: "queued_review".to_string(),
                    entry: candidate.entry,
                    target_id: Some(cur.id),
                    dlp_redactions,
                })
            }
            Some(cur) => {
                let sim = text_cosine_similarity(&cur.content, &merged_content);
                if sim > 0.96 && input.low_risk_updates.is_empty() {
                    let reinforced = self.record_feedback(&cur.id, "helped")?;
                    return Ok(EvolveEntityResult {
                        action: "reinforced".to_string(),
                        entry: reinforced,
                        target_id: Some(cur.id),
                        dlp_redactions,
                    });
                }

                let day = Utc::now().format("%Y-%m-%d").to_string();
                let mut evo_notes = String::new();
                if !input.low_risk_updates.is_empty() {
                    let items: Vec<String> = input
                        .low_risk_updates
                        .iter()
                        .map(|(k, v)| format!("{k}={v}"))
                        .collect();
                    evo_notes = format!("\n- `{day}` 自动演化低风险字段：{}", items.join(", "));
                }
                let next_content = if let Some(pos) = cur.content.find("## 人工沉淀与踩坑笔记") {
                    let manual_section = cur.content[pos..].trim();
                    format!("{merged_content}\n\n{manual_section}{evo_notes}")
                } else if !evo_notes.is_empty() {
                    format!("{merged_content}\n\n## 演化记录{evo_notes}")
                } else {
                    merged_content
                };

                let mut tags = cur.tags.clone();
                for t in &input.tags {
                    if !tags.iter().any(|x| x.eq_ignore_ascii_case(t)) {
                        tags.push(t.clone());
                    }
                }
                let updated = self.update_memory(
                    &cur.id,
                    UpdateMemoryInput {
                        title: Some(input.title),
                        content: Some(next_content),
                        summary: Some(clean_summary),
                        tags: Some(tags),
                        confidence: Some((cur.confidence + 0.01).min(0.99)),
                        ..Default::default()
                    },
                )?;
                Ok(EvolveEntityResult {
                    action: "auto_evolved".to_string(),
                    entry: updated,
                    target_id: Some(cur.id),
                    dlp_redactions,
                })
            }
        }
    }

    pub fn resolve_evolution(
        &self,
        candidate_id: &str,
        action: &str,
    ) -> Result<MemoryEntryRecord, MemoryOpError> {
        let candidate = self
            .get_memory(candidate_id)?
            .ok_or_else(|| MemoryOpError::NotFound(format!("candidate not found: {candidate_id}")))?;
        match action.trim().to_ascii_lowercase().as_str() {
            "reject" => self.update_memory(
                candidate_id,
                UpdateMemoryInput {
                    status: Some("archived".to_string()),
                    ..Default::default()
                },
            ),
            "approve" => {
                if let Some(target_id) = candidate.supersedes_id.as_deref() {
                    if let Some(t) = self.get_memory(target_id)? {
                        let day = Utc::now().format("%Y-%m-%d").to_string();
                        let merged = format!(
                            "{}\n\n## 演化记录\n- `{day}` 已采纳候选 [[{}]]（supersedes）",
                            candidate.content.trim(),
                            candidate.id
                        );
                        let updated = self.update_memory(
                            &t.id,
                            UpdateMemoryInput {
                                content: Some(merged),
                                summary: Some(candidate.summary.clone()),
                                confidence: Some((t.confidence + 0.02).min(0.99)),
                                ..Default::default()
                            },
                        )?;
                        let _ = self.update_memory(
                            candidate_id,
                            UpdateMemoryInput {
                                status: Some("superseded".to_string()),
                                ..Default::default()
                            },
                        );
                        let _ = self.create_edge(LinkMemoryInput {
                            source_id: t.id.clone(),
                            target_id: candidate.id,
                            relation: Some("supersedes".to_string()),
                            weight: Some(1.5),
                        });
                        return Ok(updated);
                    }
                }
                self.update_memory(
                    candidate_id,
                    UpdateMemoryInput {
                        status: Some("active".to_string()),
                        ..Default::default()
                    },
                )
            }
            other => Err(MemoryOpError::BadRequest(format!(
                "invalid resolve action: {other}"
            ))),
        }
    }
}

fn sync_all_wikilinks_batch_conn(conn: &mut Connection) -> Result<usize, String> {
    struct LinkRow {
        id: String,
        entity_ref: String,
        title: String,
        vault_path: String,
        content: String,
    }
    let rows: Vec<LinkRow> = {
        let mut stmt = conn
            .prepare("SELECT id, entity_ref, title, vault_path, content FROM memory_entries")
            .map_err(|e| format!("prepare batch wikilinks: {e}"))?;
        let out = stmt
            .query_map([], |r| {
                Ok(LinkRow {
                    id: r.get(0)?,
                    entity_ref: r.get(1)?,
                    title: r.get(2)?,
                    vault_path: r.get(3)?,
                    content: r.get(4)?,
                })
            })
            .map_err(|e| format!("query batch wikilinks: {e}"))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("collect batch wikilinks: {e}"))?;
        out
    };

    let mut lookup: HashMap<String, String> = HashMap::with_capacity(rows.len() * 4);
    for r in &rows {
        lookup.entry(r.id.to_lowercase()).or_insert_with(|| r.id.clone());
        if !r.entity_ref.trim().is_empty() {
            lookup
                .entry(r.entity_ref.trim().to_lowercase())
                .or_insert_with(|| r.id.clone());
        }
        if !r.title.trim().is_empty() {
            lookup
                .entry(r.title.trim().to_lowercase())
                .or_insert_with(|| r.id.clone());
        }
        if let Some(stem) = Path::new(&r.vault_path).file_stem().and_then(|s| s.to_str()) {
            let k = stem.trim().to_lowercase();
            if !k.is_empty() {
                lookup.entry(k).or_insert_with(|| r.id.clone());
            }
        }
    }

    let mut existing_edges: HashSet<(String, String)> = HashSet::new();
    {
        let mut stmt = conn
            .prepare("SELECT source_id, target_id FROM memory_edges")
            .map_err(|e| format!("prepare existing edges: {e}"))?;
        let pairs = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| format!("query existing edges: {e}"))?;
        for p in pairs.flatten() {
            existing_edges.insert(p);
        }
    }

    let now = Utc::now().timestamp_millis();
    let mut to_insert: Vec<(String, String)> = Vec::new();
    for r in &rows {
        let links = extract_wikilinks(&r.content);
        for raw_target in links {
            let key = raw_target.trim().to_lowercase();
            let Some(tid) = lookup.get(&key) else {
                continue;
            };
            if tid == &r.id {
                continue;
            }
            if existing_edges.insert((r.id.clone(), tid.clone())) {
                to_insert.push((r.id.clone(), tid.clone()));
            }
        }
    }

    if to_insert.is_empty() {
        return Ok(0);
    }
    let tx = conn
        .transaction()
        .map_err(|e| format!("begin wikilink batch tx: {e}"))?;
    let mut created = 0usize;
    {
        let mut insert_stmt = tx
            .prepare_cached(
                "INSERT INTO memory_edges (id, source_id, target_id, relation, weight, created_at)
                 VALUES (?1, ?2, ?3, 'relates_to', 1.0, ?4)",
            )
            .map_err(|e| format!("prepare insert edge: {e}"))?;
        for (src, dst) in to_insert {
            let edge_id = format!("edge_{}", Uuid::new_v4().simple());
            if insert_stmt.execute(params![edge_id, src, dst, now]).is_ok() {
                created += 1;
            }
        }
    }
    tx.commit()
        .map_err(|e| format!("commit wikilink batch tx: {e}"))?;
    Ok(created)
}

fn sync_wikilinks_for_entry_conn(conn: &Connection, entry: &MemoryEntryRecord) -> Result<usize, String> {
    let links = extract_wikilinks(&entry.content);
    if links.is_empty() {
        return Ok(0);
    }
    let now = Utc::now().timestamp_millis();
    let mut created = 0usize;
    let mut seen_targets = HashSet::new();

    for raw_target in links {
        let target_l = raw_target.trim().to_lowercase();
        if target_l.is_empty() {
            continue;
        }
        let target_id: Option<String> = conn
            .query_row(
                "SELECT id FROM memory_entries
                 WHERE LOWER(id) = ?1 OR LOWER(entity_ref) = ?1 OR LOWER(title) = ?1
                    OR LOWER(vault_path) LIKE ?2
                 LIMIT 1",
                params![target_l, format!("%/{target_l}.md")],
                |r| r.get(0),
            )
            .optional()
            .unwrap_or(None);
        let Some(tid) = target_id else {
            continue;
        };
        if tid == entry.id || !seen_targets.insert(tid.clone()) {
            continue;
        }
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM memory_edges WHERE source_id = ?1 AND target_id = ?2 LIMIT 1",
                params![entry.id, tid],
                |r| r.get(0),
            )
            .optional()
            .unwrap_or(None);
        if exists.is_some() {
            continue;
        }
        let edge_id = format!("edge_{}", Uuid::new_v4().simple());
        if conn
            .execute(
                "INSERT INTO memory_edges (id, source_id, target_id, relation, weight, created_at)
                 VALUES (?1, ?2, ?3, 'relates_to', 1.0, ?4)",
                params![edge_id, entry.id, tid, now],
            )
            .is_ok()
        {
            created += 1;
        }
    }
    Ok(created)
}
