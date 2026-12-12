use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::RwLock;

use chrono::Utc;
use serde::{Deserialize, Serialize};

use crate::rope::{compute_diff_hunks, DiffHunk, RopeBuffer};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FileChangeKind {
    Created,
    Modified,
    Deleted,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FileChangeEntry {
    pub path: String,
    pub kind: FileChangeKind,
    pub before_hash: Option<String>,
    pub after_hash: Option<String>,
    pub hunks: Vec<DiffHunk>,
    pub added_lines: usize,
    pub removed_lines: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TurnChangeSet {
    pub turn_id: String,
    pub session_id: String,
    pub recorded_at_ms: i64,
    pub files: Vec<FileChangeEntry>,
    pub total_added: usize,
    pub total_removed: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SessionDiffAggregate {
    pub session_id: String,
    pub turn_count: usize,
    pub touched_paths: Vec<String>,
    pub total_added: usize,
    pub total_removed: usize,
}

pub struct ChangeSetTracker {
    by_session: RwLock<HashMap<String, Vec<TurnChangeSet>>>,
}

impl Default for ChangeSetTracker {
    fn default() -> Self {
        Self::new()
    }
}

impl ChangeSetTracker {
    pub fn new() -> Self {
        Self {
            by_session: RwLock::new(HashMap::new()),
        }
    }

    pub fn capture_snapshot(
        session_id: &str,
        turn_id: &str,
        before_files: &BTreeMap<String, String>,
        after_files: &BTreeMap<String, String>,
    ) -> TurnChangeSet {
        let mut all_paths = BTreeSet::new();
        for k in before_files.keys() {
            all_paths.insert(k.clone());
        }
        for k in after_files.keys() {
            all_paths.insert(k.clone());
        }

        let mut files = Vec::new();
        let mut total_added = 0usize;
        let mut total_removed = 0usize;

        for path in all_paths {
            match (before_files.get(&path), after_files.get(&path)) {
                (None, Some(after)) => {
                    let hunks = compute_diff_hunks(
                        &RopeBuffer::from_str_text(""),
                        &RopeBuffer::from_str_text(after),
                        3,
                    );
                    let added_lines = after.lines().count();
                    total_added += added_lines;
                    files.push(FileChangeEntry {
                        path,
                        kind: FileChangeKind::Created,
                        before_hash: None,
                        after_hash: Some(fnv1a_hex(after.as_bytes())),
                        hunks,
                        added_lines,
                        removed_lines: 0,
                    });
                }
                (Some(before), None) => {
                    let hunks = compute_diff_hunks(
                        &RopeBuffer::from_str_text(before),
                        &RopeBuffer::from_str_text(""),
                        3,
                    );
                    let removed_lines = before.lines().count();
                    total_removed += removed_lines;
                    files.push(FileChangeEntry {
                        path,
                        kind: FileChangeKind::Deleted,
                        before_hash: Some(fnv1a_hex(before.as_bytes())),
                        after_hash: None,
                        hunks,
                        added_lines: 0,
                        removed_lines,
                    });
                }
                (Some(before), Some(after)) if before != after => {
                    let b_rope = RopeBuffer::from_str_text(before);
                    let a_rope = RopeBuffer::from_str_text(after);
                    let hunks = compute_diff_hunks(&b_rope, &a_rope, 3);
                    let mut added_lines = 0usize;
                    let mut removed_lines = 0usize;
                    for hunk in &hunks {
                        for line in &hunk.lines {
                            match line.kind {
                                crate::rope::DiffLineKind::Added => added_lines += 1,
                                crate::rope::DiffLineKind::Removed => removed_lines += 1,
                                crate::rope::DiffLineKind::Context => {}
                            }
                        }
                    }
                    total_added += added_lines;
                    total_removed += removed_lines;
                    files.push(FileChangeEntry {
                        path,
                        kind: FileChangeKind::Modified,
                        before_hash: Some(fnv1a_hex(before.as_bytes())),
                        after_hash: Some(fnv1a_hex(after.as_bytes())),
                        hunks,
                        added_lines,
                        removed_lines,
                    });
                }
                _ => {}
            }
        }

        TurnChangeSet {
            turn_id: turn_id.to_string(),
            session_id: session_id.to_string(),
            recorded_at_ms: Utc::now().timestamp_millis(),
            files,
            total_added,
            total_removed,
        }
    }

    pub fn record_turn_change_set(&self, change_set: TurnChangeSet) -> TurnChangeSet {
        let mut guard = self.by_session.write().unwrap();
        let entry = guard.entry(change_set.session_id.clone()).or_default();
        if let Some(pos) = entry.iter().position(|c| c.turn_id == change_set.turn_id) {
            entry[pos] = change_set.clone();
        } else {
            entry.push(change_set.clone());
        }
        change_set
    }

    pub fn list_session_change_sets(&self, session_id: &str) -> Vec<TurnChangeSet> {
        self.by_session
            .read()
            .unwrap()
            .get(session_id)
            .cloned()
            .unwrap_or_default()
    }

    pub fn get_turn_change_set(&self, session_id: &str, turn_id: &str) -> Option<TurnChangeSet> {
        self.by_session
            .read()
            .unwrap()
            .get(session_id)
            .and_then(|list| list.iter().find(|c| c.turn_id == turn_id).cloned())
    }

    pub fn aggregate_session_diff(&self, session_id: &str) -> SessionDiffAggregate {
        let sets = self.list_session_change_sets(session_id);
        let mut touched = BTreeSet::new();
        let mut total_added = 0usize;
        let mut total_removed = 0usize;
        for cs in &sets {
            total_added += cs.total_added;
            total_removed += cs.total_removed;
            for f in &cs.files {
                touched.insert(f.path.clone());
            }
        }
        SessionDiffAggregate {
            session_id: session_id.to_string(),
            turn_count: sets.len(),
            touched_paths: touched.into_iter().collect(),
            total_added,
            total_removed,
        }
    }
}

fn fnv1a_hex(data: &[u8]) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for &b in data {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{:016x}", hash)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn captures_created_modified_deleted_and_aggregates_turns() {
        let tracker = ChangeSetTracker::new();

        let mut before1 = BTreeMap::new();
        before1.insert("src/main.rs".to_string(), "fn main() {\n    old();\n}\n".to_string());
        before1.insert("obsolete.txt".to_string(), "remove me\n".to_string());

        let mut after1 = BTreeMap::new();
        after1.insert(
            "src/main.rs".to_string(),
            "fn main() {\n    new_v1();\n    extra();\n}\n".to_string(),
        );
        after1.insert("README.md".to_string(), "# MateOne\nLine 2\n".to_string());

        let cs1 = ChangeSetTracker::capture_snapshot("sess_1", "turn_1", &before1, &after1);
        assert_eq!(cs1.files.len(), 3);
        assert_eq!(cs1.files[0].kind, FileChangeKind::Created); // README.md
        assert_eq!(cs1.files[1].kind, FileChangeKind::Deleted); // obsolete.txt
        assert_eq!(cs1.files[2].kind, FileChangeKind::Modified); // src/main.rs
        assert!(cs1.total_added >= 4);
        assert!(cs1.total_removed >= 2);
        tracker.record_turn_change_set(cs1);

        let cs2 = ChangeSetTracker::capture_snapshot(
            "sess_1",
            "turn_2",
            &BTreeMap::new(),
            &BTreeMap::from([("new_file.rs".to_string(), "pub fn hi() {}\n".to_string())]),
        );
        tracker.record_turn_change_set(cs2);

        let agg = tracker.aggregate_session_diff("sess_1");
        assert_eq!(agg.turn_count, 2);
        assert_eq!(agg.touched_paths.len(), 4);
        assert!(tracker.get_turn_change_set("sess_1", "turn_1").is_some());
    }
}
