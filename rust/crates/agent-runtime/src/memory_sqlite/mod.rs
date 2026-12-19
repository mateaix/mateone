mod helpers;
pub mod types;
#[cfg(test)]
mod tests;

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::local_store::LocalMemory;
pub use helpers::resolve_project_scope;
use helpers::*;
pub use types::*;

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
             PRAGMA busy_timeout = 5000;",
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
        let mut sql = String::from(
            "SELECT id, account_id, scope, scope_id, category, title, summary, content,
                    tags_json, importance, pinned, source_session_id, access_count,
                    last_accessed_at, created_at, updated_at
             FROM memory_entries WHERE 1=1",
        );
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
                last_accessed_at, created_at, updated_at, content_hash
             ) VALUES (?1, 'local', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, NULL, ?12, ?12, ?13)",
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
        let now = Utc::now().timestamp_millis();
        let hash = compute_content_hash(&scope, &scope_id, &title, &content);

        let tx = conn
            .transaction()
            .map_err(|e| MemoryOpError::Internal(format!("begin update tx: {e}")))?;
        tx.execute(
            "UPDATE memory_entries
             SET scope = ?2, scope_id = ?3, category = ?4, title = ?5, summary = ?6,
                 content = ?7, tags_json = ?8, importance = ?9, pinned = ?10,
                 updated_at = ?11, content_hash = ?12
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

        get_memory_conn(&conn, id)
            .map_err(MemoryOpError::Internal)?
            .ok_or_else(|| MemoryOpError::Internal("updated memory missing".into()))
    }

    pub fn delete_memory(&self, id: &str) -> Result<bool, MemoryOpError> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| MemoryOpError::Internal("memory db lock poisoned".into()))?;
        let tx = conn
            .transaction()
            .map_err(|e| MemoryOpError::Internal(format!("begin delete tx: {e}")))?;
        sync_fts_delete(&tx, id).map_err(MemoryOpError::Internal)?;
        let affected = tx
            .execute("DELETE FROM memory_entries WHERE id = ?1", params![id])
            .map_err(|e| MemoryOpError::Internal(format!("delete memory failed: {e}")))?;
        tx.commit()
            .map_err(|e| MemoryOpError::Internal(format!("commit delete memory: {e}")))?;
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
        let mut like_sql = String::from(
            "SELECT id, account_id, scope, scope_id, category, title, summary, content,
                    tags_json, importance, pinned, source_session_id, access_count,
                    last_accessed_at, created_at, updated_at
             FROM memory_entries WHERE 1=1",
        );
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
        let mut sql = String::from(
            "SELECT id, account_id, scope, scope_id, category, title, summary, content,
                    tags_json, importance, pinned, source_session_id, access_count,
                    last_accessed_at, created_at, updated_at
             FROM memory_entries WHERE 1=1",
        );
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

        let db_size_bytes = fs::metadata(&self.db_path).map(|m| m.len()).unwrap_or(0);
        let snapshot = build_index_snapshot_conn(&conn, None).map_err(MemoryOpError::Internal)?;

        Ok(MemoryStats {
            engine: "sqlite-fts5-wal".to_string(),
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
}
