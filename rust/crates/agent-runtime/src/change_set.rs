use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::Path;
use std::process::Command;
use std::sync::RwLock;

use chrono::Utc;
use serde::{Deserialize, Serialize};

use crate::rope::{compute_diff_hunks, DiffHunk, RopeBuffer};

const MAX_SNAPSHOT_BYTES: usize = 256 * 1024;
const MAX_SNAPSHOT_FILES: usize = 200;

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
    #[serde(default)]
    pub reverted_paths: Vec<String>,
    #[serde(default)]
    pub worktree_branch: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WorkspaceTurnSnapshot {
    pub repo_root: String,
    pub branch: String,
    pub dirty_contents: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RevertChangeSetResult {
    pub turn_id: String,
    pub reverted_paths: Vec<String>,
    pub skipped_paths: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ReapplyChangeSetResult {
    pub turn_id: String,
    pub reapplied_paths: Vec<String>,
    pub skipped_paths: Vec<String>,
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
    rollback_snapshots: RwLock<HashMap<(String, String), BTreeMap<String, Option<String>>>>,
    reapply_snapshots: RwLock<HashMap<(String, String), BTreeMap<String, Option<String>>>>,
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
            rollback_snapshots: RwLock::new(HashMap::new()),
            reapply_snapshots: RwLock::new(HashMap::new()),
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
            reverted_paths: Vec::new(),
            worktree_branch: None,
        }
    }

    pub fn finalize_workspace_turn_change_set(
        &self,
        session_id: &str,
        turn_id: &str,
        pre: &WorkspaceTurnSnapshot,
    ) -> Option<TurnChangeSet> {
        let repo_root = Path::new(&pre.repo_root);
        let post_paths = list_git_dirty_paths(repo_root);
        let mut candidate_paths = BTreeSet::new();
        for p in pre.dirty_contents.keys() {
            candidate_paths.insert(p.clone());
        }
        for p in post_paths {
            candidate_paths.insert(p);
        }

        let mut before_files = BTreeMap::new();
        let mut after_files = BTreeMap::new();
        let mut rollback_map: BTreeMap<String, Option<String>> = BTreeMap::new();
        let mut reapply_map: BTreeMap<String, Option<String>> = BTreeMap::new();

        for rel_path in candidate_paths.into_iter().take(MAX_SNAPSHOT_FILES) {
            if !is_safe_snapshot_path(&rel_path) {
                continue;
            }
            let before = if let Some(prev_dirty) = pre.dirty_contents.get(&rel_path) {
                Some(prev_dirty.clone())
            } else {
                read_git_head_text(repo_root, &rel_path)
            };
            let after = read_workspace_text(repo_root, &rel_path);

            if before == after {
                continue;
            }
            rollback_map.insert(rel_path.clone(), before.clone());
            reapply_map.insert(rel_path.clone(), after.clone());
            if let Some(b) = before {
                before_files.insert(rel_path.clone(), b);
            }
            if let Some(a) = after {
                after_files.insert(rel_path, a);
            }
        }

        if before_files.is_empty() && after_files.is_empty() {
            return None;
        }

        let mut cs = Self::capture_snapshot(session_id, turn_id, &before_files, &after_files);
        if cs.files.is_empty() {
            return None;
        }
        cs.worktree_branch = Some(pre.branch.clone());

        self.rollback_snapshots
            .write()
            .unwrap()
            .insert((session_id.to_string(), turn_id.to_string()), rollback_map);
        self.reapply_snapshots
            .write()
            .unwrap()
            .insert((session_id.to_string(), turn_id.to_string()), reapply_map);

        Some(self.record_turn_change_set(cs))
    }

    /// Records a change set from explicit before/after content maps and retains reversible
    /// rollback/reapply snapshots so HTTP-recorded turns also support undo/reapply.
    pub fn record_turn_change_set_with_snapshots(
        &self,
        session_id: &str,
        turn_id: &str,
        before_files: &BTreeMap<String, String>,
        after_files: &BTreeMap<String, String>,
    ) -> TurnChangeSet {
        let cs = Self::capture_snapshot(session_id, turn_id, before_files, after_files);
        let mut rollback_map: BTreeMap<String, Option<String>> = BTreeMap::new();
        let mut reapply_map: BTreeMap<String, Option<String>> = BTreeMap::new();
        for f in &cs.files {
            if !is_safe_snapshot_path(&f.path) {
                continue;
            }
            rollback_map.insert(f.path.clone(), before_files.get(&f.path).cloned());
            reapply_map.insert(f.path.clone(), after_files.get(&f.path).cloned());
        }
        self.rollback_snapshots
            .write()
            .unwrap()
            .insert((session_id.to_string(), turn_id.to_string()), rollback_map);
        self.reapply_snapshots
            .write()
            .unwrap()
            .insert((session_id.to_string(), turn_id.to_string()), reapply_map);
        self.record_turn_change_set(cs)
    }

    pub fn revert_turn_change_set(
        &self,
        repo_dir: &Path,
        session_id: &str,
        turn_id: &str,
        path_filter: Option<&str>,
    ) -> Result<RevertChangeSetResult, String> {
        let canonical_root = std::fs::canonicalize(repo_dir)
            .map_err(|e| format!("Invalid repository directory: {e}"))?;

        let snapshots = self.rollback_snapshots.read().unwrap();
        let map = snapshots
            .get(&(session_id.to_string(), turn_id.to_string()))
            .cloned()
            .ok_or_else(|| {
                format!("No rollback snapshot stored for session '{session_id}' turn '{turn_id}'")
            })?;
        drop(snapshots);

        let (reverted_paths, skipped_paths) =
            apply_snapshot_map(&canonical_root, map, path_filter);

        if !reverted_paths.is_empty() {
            let mut guard = self.by_session.write().unwrap();
            if let Some(sets) = guard.get_mut(session_id) {
                if let Some(cs) = sets.iter_mut().find(|c| c.turn_id == turn_id) {
                    for p in &reverted_paths {
                        if !cs.reverted_paths.contains(p) {
                            cs.reverted_paths.push(p.clone());
                        }
                    }
                }
            }
        }

        Ok(RevertChangeSetResult {
            turn_id: turn_id.to_string(),
            reverted_paths,
            skipped_paths,
        })
    }

    pub fn reapply_turn_change_set(
        &self,
        repo_dir: &Path,
        session_id: &str,
        turn_id: &str,
        path_filter: Option<&str>,
    ) -> Result<ReapplyChangeSetResult, String> {
        let canonical_root = std::fs::canonicalize(repo_dir)
            .map_err(|e| format!("Invalid repository directory: {e}"))?;

        let snapshots = self.reapply_snapshots.read().unwrap();
        let map = snapshots
            .get(&(session_id.to_string(), turn_id.to_string()))
            .cloned()
            .ok_or_else(|| {
                format!("No reapply snapshot stored for session '{session_id}' turn '{turn_id}'")
            })?;
        drop(snapshots);

        let (reapplied_paths, skipped_paths) =
            apply_snapshot_map(&canonical_root, map, path_filter);

        if !reapplied_paths.is_empty() {
            let mut guard = self.by_session.write().unwrap();
            if let Some(sets) = guard.get_mut(session_id) {
                if let Some(cs) = sets.iter_mut().find(|c| c.turn_id == turn_id) {
                    cs.reverted_paths.retain(|p| !reapplied_paths.contains(p));
                }
            }
        }

        Ok(ReapplyChangeSetResult {
            turn_id: turn_id.to_string(),
            reapplied_paths,
            skipped_paths,
        })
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

fn apply_snapshot_map(
    canonical_root: &Path,
    map: BTreeMap<String, Option<String>>,
    path_filter: Option<&str>,
) -> (Vec<String>, Vec<String>) {
    let filter = path_filter.map(str::trim).filter(|s| !s.is_empty());
    let mut applied = Vec::new();
    let mut skipped = Vec::new();

    for (rel_path, content_opt) in map {
        if let Some(only) = filter {
            if rel_path != only {
                continue;
            }
        }
        if !is_safe_snapshot_path(&rel_path) {
            skipped.push(rel_path);
            continue;
        }
        let target = canonical_root.join(&rel_path);
        if !target.starts_with(canonical_root) {
            skipped.push(rel_path);
            continue;
        }
        match content_opt {
            Some(text) => {
                if let Some(parent) = target.parent() {
                    if let Err(e) = std::fs::create_dir_all(parent) {
                        skipped.push(format!("{rel_path}: {e}"));
                        continue;
                    }
                }
                match std::fs::write(&target, text.as_bytes()) {
                    Ok(()) => applied.push(rel_path),
                    Err(_) => skipped.push(rel_path),
                }
            }
            None => {
                if target.exists() {
                    match std::fs::remove_file(&target) {
                        Ok(()) => applied.push(rel_path),
                        Err(_) => skipped.push(rel_path),
                    }
                } else {
                    applied.push(rel_path);
                }
            }
        }
    }
    (applied, skipped)
}

fn fnv1a_hex(data: &[u8]) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for &b in data {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{:016x}", hash)
}

fn is_safe_snapshot_path(rel_path: &str) -> bool {
    let trimmed = rel_path.trim();
    if trimmed.is_empty() || trimmed.starts_with('/') || trimmed.contains("..") {
        return false;
    }
    !trimmed.starts_with(".git/")
        && !trimmed.starts_with("target/")
        && !trimmed.starts_with("node_modules/")
        && !trimmed.starts_with("dist/")
        && !trimmed.contains("/target/")
        && !trimmed.contains("/node_modules/")
}

fn run_git_bytes(repo_dir: &Path, args: &[&str]) -> Option<Vec<u8>> {
    let out = Command::new("git").arg("-C").arg(repo_dir).args(args).output().ok()?;
    if out.status.success() {
        Some(out.stdout)
    } else {
        None
    }
}

fn list_git_dirty_paths(repo_dir: &Path) -> Vec<String> {
    let Some(bytes) = run_git_bytes(repo_dir, &["status", "--porcelain=v1", "-uall"]) else {
        return Vec::new();
    };
    let raw = String::from_utf8_lossy(&bytes);
    let mut paths = Vec::new();
    for line in raw.lines() {
        if line.len() < 4 {
            continue;
        }
        let body = line[3..].trim();
        let path_part = body.split(" -> ").last().unwrap_or(body).trim();
        let unquoted = path_part.trim_matches('"');
        if is_safe_snapshot_path(unquoted) {
            paths.push(unquoted.to_string());
        }
    }
    paths
}

fn read_workspace_text(repo_root: &Path, rel_path: &str) -> Option<String> {
    let full = repo_root.join(rel_path);
    let meta = std::fs::metadata(&full).ok()?;
    if !meta.is_file() || meta.len() as usize > MAX_SNAPSHOT_BYTES {
        return None;
    }
    let bytes = std::fs::read(&full).ok()?;
    if bytes.contains(&0) {
        return None;
    }
    String::from_utf8(bytes).ok()
}

fn read_git_head_text(repo_root: &Path, rel_path: &str) -> Option<String> {
    let spec = format!("HEAD:{rel_path}");
    let bytes = run_git_bytes(repo_root, &["show", &spec])?;
    if bytes.len() > MAX_SNAPSHOT_BYTES || bytes.contains(&0) {
        return None;
    }
    String::from_utf8(bytes).ok()
}

pub fn capture_workspace_pre_turn_snapshot(cwd: &Path) -> Option<WorkspaceTurnSnapshot> {
    let top_bytes = run_git_bytes(cwd, &["rev-parse", "--show-toplevel"])?;
    let repo_root = String::from_utf8_lossy(&top_bytes).trim().to_string();
    if repo_root.is_empty() {
        return None;
    }
    let root_path = Path::new(&repo_root);
    let branch = run_git_bytes(root_path, &["rev-parse", "--abbrev-ref", "HEAD"])
        .map(|b| String::from_utf8_lossy(&b).trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "HEAD".to_string());

    let mut dirty_contents = BTreeMap::new();
    for rel_path in list_git_dirty_paths(root_path)
        .into_iter()
        .take(MAX_SNAPSHOT_FILES)
    {
        if let Some(txt) = read_workspace_text(root_path, &rel_path) {
            dirty_contents.insert(rel_path, txt);
        }
    }

    Some(WorkspaceTurnSnapshot {
        repo_root,
        branch,
        dirty_contents,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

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

    #[test]
    fn captures_and_reverts_clean_dirty_created_and_deleted_files_in_git_repo() {
        let base = std::env::temp_dir().join(format!(
            "mateone_cs_revert_{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&base).unwrap();
        let git = |args: &[&str]| {
            let out = Command::new("git").arg("-C").arg(&base).args(args).output().unwrap();
            assert!(out.status.success(), "git {:?} failed: {}", args, String::from_utf8_lossy(&out.stderr));
        };
        git(&["init"]);
        git(&["config", "user.email", "ci@mate.vip"]);
        git(&["config", "user.name", "MateOne CI"]);
        fs::write(base.join("clean.rs"), "fn clean() {}\n").unwrap();
        fs::write(base.join("dirty.rs"), "fn dirty_head() {}\n").unwrap();
        fs::write(base.join("gone.rs"), "fn delete_me() {}\n").unwrap();
        git(&["add", "."]);
        git(&["commit", "-m", "init"]);

        // Pre-existing dirty edit before turn begins
        fs::write(base.join("dirty.rs"), "fn dirty_before_turn() {}\n").unwrap();

        let pre = capture_workspace_pre_turn_snapshot(&base).unwrap();

        // Simulate agent turn edits: modify clean, modify dirty, create new, delete gone
        fs::write(base.join("clean.rs"), "fn clean_v2() {}\n").unwrap();
        fs::write(base.join("dirty.rs"), "fn dirty_after_turn() {}\n").unwrap();
        fs::write(base.join("added.rs"), "pub fn brand_new() {}\n").unwrap();
        fs::remove_file(base.join("gone.rs")).unwrap();

        let tracker = ChangeSetTracker::new();
        let cs = tracker
            .finalize_workspace_turn_change_set("sess_git", "turn_git_1", &pre)
            .expect("expected non-empty turn change set");
        assert_eq!(cs.files.len(), 4);

        // Revert all files from turn_git_1
        let rev = tracker
            .revert_turn_change_set(&base, "sess_git", "turn_git_1", None)
            .unwrap();
        assert_eq!(rev.reverted_paths.len(), 4);
        assert_eq!(fs::read_to_string(base.join("clean.rs")).unwrap(), "fn clean() {}\n");
        assert_eq!(
            fs::read_to_string(base.join("dirty.rs")).unwrap(),
            "fn dirty_before_turn() {}\n"
        );
        assert!(!base.join("added.rs").exists());
        assert_eq!(fs::read_to_string(base.join("gone.rs")).unwrap(), "fn delete_me() {}\n");

        let stored = tracker.get_turn_change_set("sess_git", "turn_git_1").unwrap();
        assert_eq!(stored.reverted_paths.len(), 4);

        // Reapply single file first (clean.rs)
        let partial = tracker
            .reapply_turn_change_set(&base, "sess_git", "turn_git_1", Some("clean.rs"))
            .unwrap();
        assert_eq!(partial.reapplied_paths, vec!["clean.rs".to_string()]);
        assert_eq!(fs::read_to_string(base.join("clean.rs")).unwrap(), "fn clean_v2() {}\n");
        let after_partial = tracker.get_turn_change_set("sess_git", "turn_git_1").unwrap();
        assert_eq!(after_partial.reverted_paths.len(), 3);

        // Reapply remaining files from turn_git_1
        let full = tracker
            .reapply_turn_change_set(&base, "sess_git", "turn_git_1", None)
            .unwrap();
        assert_eq!(full.reapplied_paths.len(), 4);
        assert_eq!(fs::read_to_string(base.join("dirty.rs")).unwrap(), "fn dirty_after_turn() {}\n");
        assert_eq!(fs::read_to_string(base.join("added.rs")).unwrap(), "pub fn brand_new() {}\n");
        assert!(!base.join("gone.rs").exists());
        let after_full = tracker.get_turn_change_set("sess_git", "turn_git_1").unwrap();
        assert!(after_full.reverted_paths.is_empty());

        // Also test HTTP snapshot path & unsafe path traversal filtering
        let mut before_http = BTreeMap::new();
        before_http.insert("clean.rs".to_string(), "before\n".to_string());
        before_http.insert("../evil.rs".to_string(), "x".to_string());
        let mut after_http = BTreeMap::new();
        after_http.insert("clean.rs".to_string(), "after\n".to_string());
        after_http.insert("../evil.rs".to_string(), "y".to_string());
        let cs_http = tracker.record_turn_change_set_with_snapshots("sess_http", "t1", &before_http, &after_http);
        assert_eq!(cs_http.turn_id, "t1");
        let r1 = tracker.revert_turn_change_set(&base, "sess_http", "t1", None).unwrap();
        assert_eq!(r1.reverted_paths, vec!["clean.rs".to_string()]);
        assert_eq!(fs::read_to_string(base.join("clean.rs")).unwrap(), "before\n");
        let r2 = tracker.reapply_turn_change_set(&base, "sess_http", "t1", None).unwrap();
        assert_eq!(r2.reapplied_paths, vec!["clean.rs".to_string()]);
        assert_eq!(fs::read_to_string(base.join("clean.rs")).unwrap(), "after\n");

        let _ = fs::remove_dir_all(&base);
    }
}
