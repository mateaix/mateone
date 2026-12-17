use std::collections::HashMap;
use std::fs;
use std::path::Path;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::sync::RwLock;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ProjectContextNote {
    pub id: String,
    pub title: String,
    pub commit_sha: Option<String>,
    pub updated_at_ms: i64,
    pub tags: Vec<String>,
    pub paths: Vec<String>,
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchHit {
    pub note: ProjectContextNote,
    pub score: i64,
}

impl ProjectContextNote {
    pub fn to_markdown(&self) -> String {
        let mut out = String::from("---\n");
        out.push_str(&format!("id: {}\n", self.id));
        out.push_str(&format!("title: {}\n", self.title));
        if let Some(sha) = &self.commit_sha {
            out.push_str(&format!("commit_sha: {}\n", sha));
        }
        out.push_str(&format!("updated_at_ms: {}\n", self.updated_at_ms));
        if !self.tags.is_empty() {
            out.push_str(&format!("tags: {}\n", self.tags.join(", ")));
        }
        if !self.paths.is_empty() {
            out.push_str(&format!("paths: {}\n", self.paths.join(", ")));
        }
        out.push_str("---\n");
        out.push_str(&self.body);
        if !self.body.ends_with('\n') {
            out.push('\n');
        }
        out
    }

    pub fn from_markdown(raw: &str) -> Result<Self, String> {
        let trimmed = raw.trim_start();
        if !trimmed.starts_with("---\n") && !trimmed.starts_with("---\r\n") {
            return Err("missing frontmatter header".to_string());
        }
        let after_open = trimmed
            .strip_prefix("---\r\n")
            .or_else(|| trimmed.strip_prefix("---\n"))
            .unwrap_or("");
        let (header, body) = if let Some(idx) = after_open.find("\n---\n") {
            (&after_open[..idx], &after_open[idx + 5..])
        } else if let Some(idx) = after_open.find("\r\n---\r\n") {
            (&after_open[..idx], &after_open[idx + 7..])
        } else {
            return Err("missing frontmatter footer".to_string());
        };

        let mut id = None;
        let mut title = None;
        let mut commit_sha = None;
        let mut updated_at_ms = Utc::now().timestamp_millis();
        let mut tags = Vec::new();
        let mut paths = Vec::new();

        for line in header.lines() {
            if let Some((k, v)) = line.split_once(':') {
                let key = k.trim();
                let val = v.trim();
                match key {
                    "id" => id = Some(val.to_string()),
                    "title" => title = Some(val.to_string()),
                    "commit_sha" if !val.is_empty() => commit_sha = Some(val.to_string()),
                    "updated_at_ms" => {
                        if let Ok(parsed) = val.parse::<i64>() {
                            updated_at_ms = parsed;
                        }
                    }
                    "tags" => tags = split_csv(val),
                    "paths" => paths = split_csv(val),
                    _ => {}
                }
            }
        }

        Ok(Self {
            id: id.unwrap_or_else(|| format!("ctx_{}", Uuid::new_v4().simple())),
            title: title.ok_or_else(|| "missing title in frontmatter".to_string())?,
            commit_sha,
            updated_at_ms,
            tags,
            paths,
            body: body.trim_end_matches('\n').to_string(),
        })
    }
}

fn split_csv(val: &str) -> Vec<String> {
    val.split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

pub struct ProjectContextStore {
    notes: RwLock<HashMap<String, ProjectContextNote>>,
}

impl Default for ProjectContextStore {
    fn default() -> Self {
        Self::new()
    }
}

impl ProjectContextStore {
    pub fn new() -> Self {
        Self {
            notes: RwLock::new(HashMap::new()),
        }
    }

    pub fn upsert_note(
        &self,
        id: Option<String>,
        title: String,
        commit_sha: Option<String>,
        tags: Vec<String>,
        paths: Vec<String>,
        body: String,
    ) -> ProjectContextNote {
        let note_id = id
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| format!("ctx_{}", &Uuid::new_v4().simple().to_string()[..12]));
        let note = ProjectContextNote {
            id: note_id.clone(),
            title,
            commit_sha,
            updated_at_ms: Utc::now().timestamp_millis(),
            tags,
            paths,
            body,
        };
        self.notes.write().unwrap().insert(note_id, note.clone());
        note
    }

    pub fn list_notes(&self) -> Vec<ProjectContextNote> {
        let mut out: Vec<ProjectContextNote> = self.notes.read().unwrap().values().cloned().collect();
        out.sort_by_key(|n| std::cmp::Reverse(n.updated_at_ms));
        out
    }

    pub fn get_note(&self, id: &str) -> Option<ProjectContextNote> {
        self.notes.read().unwrap().get(id).cloned()
    }

    pub fn sync_from_commit(
        &self,
        commit_sha: String,
        changed_paths: Vec<String>,
        summary: String,
    ) -> ProjectContextNote {
        let short_sha = if commit_sha.len() > 8 {
            &commit_sha[..8]
        } else {
            &commit_sha
        };
        let title = format!("Commit Context {}", short_sha);
        let id = format!("commit_{}", short_sha);
        self.upsert_note(
            Some(id),
            title,
            Some(commit_sha),
            vec!["commit-sync".to_string()],
            changed_paths,
            summary,
        )
    }

    pub fn search_notes(&self, query: &str, path_prefix: Option<&str>) -> Vec<SearchHit> {
        let q_lower = query.trim().to_lowercase();
        let terms: Vec<&str> = q_lower.split_whitespace().collect();
        let prefix = path_prefix.map(|p| p.trim()).filter(|p| !p.is_empty());

        let mut hits: Vec<SearchHit> = self
            .notes
            .read()
            .unwrap()
            .values()
            .filter_map(|note| {
                let mut score = 0i64;
                if let Some(pref) = prefix {
                    let matches_path = note.paths.iter().any(|p| p.starts_with(pref));
                    if !matches_path {
                        return None;
                    }
                    score += 40;
                }

                if terms.is_empty() {
                    if prefix.is_some() {
                        score += 10;
                    }
                } else {
                    let title_l = note.title.to_lowercase();
                    let body_l = note.body.to_lowercase();
                    for term in &terms {
                        if title_l.contains(term) {
                            score += 25;
                        }
                        if note.tags.iter().any(|t| t.to_lowercase().contains(term)) {
                            score += 20;
                        }
                        if note.paths.iter().any(|p| p.to_lowercase().contains(term)) {
                            score += 15;
                        }
                        if body_l.contains(term) {
                            score += 10;
                        }
                    }
                }

                if score > 0 {
                    Some(SearchHit {
                        note: note.clone(),
                        score,
                    })
                } else {
                    None
                }
            })
            .collect();

        hits.sort_by_key(|h| std::cmp::Reverse(h.score));
        hits
    }

    pub fn save_to_dir(&self, root_dir: &Path) -> Result<usize, std::io::Error> {
        let ctx_dir = root_dir.join(".mateone").join("project-context");
        fs::create_dir_all(&ctx_dir)?;
        let guard = self.notes.read().unwrap();
        for note in guard.values() {
            let file_path = ctx_dir.join(format!("{}.md", note.id));
            fs::write(file_path, note.to_markdown())?;
        }
        Ok(guard.len())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frontmatter_roundtrip_and_commit_search_ranking() {
        let store = ProjectContextStore::new();
        let note = store.upsert_note(
            Some("auth-arch".to_string()),
            "JWT Auth Architecture".to_string(),
            Some("abc123def".to_string()),
            vec!["security".to_string(), "java".to_string()],
            vec!["java/mateone-interfaces/src/main/java/vip/mate/mateone/interfaces/security/JwtAuthFilter.java".to_string()],
            "Stateless JWT verification with local-skip dev flow.".to_string(),
        );

        let md = note.to_markdown();
        let parsed = ProjectContextNote::from_markdown(&md).expect("valid markdown");
        assert_eq!(parsed.title, "JWT Auth Architecture");
        assert_eq!(parsed.commit_sha.as_deref(), Some("abc123def"));
        assert_eq!(parsed.tags, vec!["security", "java"]);
        assert_eq!(parsed.body, "Stateless JWT verification with local-skip dev flow.");

        let synced = store.sync_from_commit(
            "deadbeef999".to_string(),
            vec!["rust/crates/agent-runtime/src/orca.rs".to_string()],
            "Added Orca attention ack logic.".to_string(),
        );
        assert_eq!(synced.commit_sha.as_deref(), Some("deadbeef999"));

        let hits = store.search_notes("attention", Some("rust/crates/agent-runtime"));
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].note.id, synced.id);
    }
}
