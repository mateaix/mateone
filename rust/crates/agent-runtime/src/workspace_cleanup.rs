use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupCandidate {
    pub id: String,
    pub path: String,
    pub relative_path: String,
    pub category: String,
    pub size_bytes: u64,
    pub file_count: u64,
    pub safe_default: bool,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceCleanupScan {
    pub root: String,
    pub candidates: Vec<CleanupCandidate>,
    pub total_reclaimable_bytes: u64,
    pub safe_reclaimable_bytes: u64,
    pub scanned_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceCleanupResult {
    pub removed_ids: Vec<String>,
    pub skipped: Vec<CleanupSkippedItem>,
    pub freed_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupSkippedItem {
    pub id: String,
    pub reason: String,
}

const SAFE_CACHE_REL_PATHS: &[(&str, &str)] = &[
    ("node_modules/.cache", "cache"),
    ("apps/web/node_modules/.cache", "cache"),
    ("apps/web/node_modules/.vite", "cache"),
    ("apps/web/dist", "build"),
    (".vite", "cache"),
    (".turbo", "cache"),
    (".next/cache", "cache"),
    ("target/tmp", "build"),
    ("rust/target/tmp", "build"),
];

pub fn dir_size_no_symlink(root: &Path) -> (u64, u64) {
    let mut total_bytes: u64 = 0;
    let mut total_files: u64 = 0;
    let mut stack = vec![root.to_path_buf()];

    while let Some(current) = stack.pop() {
        let Ok(meta) = std::fs::symlink_metadata(&current) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_file() {
            total_bytes = total_bytes.saturating_add(meta.len());
            total_files = total_files.saturating_add(1);
            continue;
        }
        if meta.is_dir() {
            if let Ok(entries) = std::fs::read_dir(&current) {
                for entry in entries.flatten() {
                    stack.push(entry.path());
                }
            }
        }
    }

    (total_bytes, total_files)
}

fn is_worktree_dirty(wt_dir: &Path) -> bool {
    let Ok(out) = Command::new("git")
        .args(["-C", &wt_dir.to_string_lossy(), "status", "--porcelain"])
        .output()
    else {
        return true;
    };
    !out.status.success() || !String::from_utf8_lossy(&out.stdout).trim().is_empty()
}

fn validate_contained_target(canonical_root: &Path, candidate: &Path) -> Option<PathBuf> {
    let meta = std::fs::symlink_metadata(candidate).ok()?;
    if meta.file_type().is_symlink() {
        return None;
    }
    let canon = std::fs::canonicalize(candidate).ok()?;
    if !canon.starts_with(canonical_root) || canon == canonical_root {
        return None;
    }
    if canon.components().any(|c| c.as_os_str() == ".git") {
        return None;
    }
    Some(canon)
}

pub fn scan_workspace_cleanup(root: &Path) -> Result<WorkspaceCleanupScan, String> {
    if !root.exists() || !root.is_dir() {
        return Err(format!("Workspace root does not exist: {}", root.display()));
    }
    let canonical_root = std::fs::canonicalize(root)
        .map_err(|e| format!("Failed to resolve workspace root: {e}"))?;

    let mut candidates = Vec::new();

    // 1. Scan `.mateone-worktrees/*`
    let worktrees_dir = canonical_root.join(".mateone-worktrees");
    if worktrees_dir.is_dir() {
        if let Ok(entries) = std::fs::read_dir(&worktrees_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if !p.is_dir() {
                    continue;
                }
                let Some(canon) = validate_contained_target(&canonical_root, &p) else {
                    continue;
                };
                let rel = canon
                    .strip_prefix(&canonical_root)
                    .map(|r| r.to_string_lossy().to_string())
                    .unwrap_or_else(|_| canon.to_string_lossy().to_string());
                let (size_bytes, file_count) = dir_size_no_symlink(&canon);
                let dirty = is_worktree_dirty(&canon);
                candidates.push(CleanupCandidate {
                    id: format!("wt:{rel}"),
                    path: canon.to_string_lossy().to_string(),
                    relative_path: rel,
                    category: "worktree".to_string(),
                    size_bytes,
                    file_count,
                    safe_default: !dirty,
                    warning: if dirty {
                        Some("Worktree has uncommitted changes.".to_string())
                    } else {
                        None
                    },
                });
            }
        }
    }

    // 2. Scan allowlisted build/cache directories
    for (rel, category) in SAFE_CACHE_REL_PATHS {
        let candidate_path = canonical_root.join(rel);
        let Some(canon) = validate_contained_target(&canonical_root, &candidate_path) else {
            continue;
        };
        let (size_bytes, file_count) = dir_size_no_symlink(&canon);
        if size_bytes == 0 && file_count == 0 {
            continue;
        }
        candidates.push(CleanupCandidate {
            id: format!("cache:{rel}"),
            path: canon.to_string_lossy().to_string(),
            relative_path: (*rel).to_string(),
            category: (*category).to_string(),
            size_bytes,
            file_count,
            safe_default: true,
            warning: None,
        });
    }

    candidates.sort_by_key(|b| std::cmp::Reverse(b.size_bytes));
    let total_reclaimable_bytes = candidates.iter().map(|c| c.size_bytes).sum();
    let safe_reclaimable_bytes = candidates
        .iter()
        .filter(|c| c.safe_default)
        .map(|c| c.size_bytes)
        .sum();

    Ok(WorkspaceCleanupScan {
        root: canonical_root.to_string_lossy().to_string(),
        candidates,
        total_reclaimable_bytes,
        safe_reclaimable_bytes,
        scanned_at_ms: chrono::Utc::now().timestamp_millis(),
    })
}

pub fn execute_workspace_cleanup(
    root: &Path,
    ids: &[String],
    allow_dirty: bool,
) -> Result<WorkspaceCleanupResult, String> {
    let scan = scan_workspace_cleanup(root)?;
    let requested: HashSet<&str> = ids.iter().map(String::as_str).collect();
    let canonical_root = std::fs::canonicalize(root)
        .map_err(|e| format!("Failed to resolve workspace root: {e}"))?;

    let mut removed_ids = Vec::new();
    let mut skipped = Vec::new();
    let mut freed_bytes: u64 = 0;
    let mut pruned_worktree = false;

    for candidate in scan.candidates {
        if !requested.contains(candidate.id.as_str()) {
            continue;
        }
        if !candidate.safe_default && !allow_dirty {
            skipped.push(CleanupSkippedItem {
                id: candidate.id,
                reason: candidate
                    .warning
                    .unwrap_or_else(|| "Requires dirty confirmation.".to_string()),
            });
            continue;
        }

        let target = PathBuf::from(&candidate.path);
        let Some(canon) = validate_contained_target(&canonical_root, &target) else {
            skipped.push(CleanupSkippedItem {
                id: candidate.id,
                reason: "Target escaped workspace bounds.".to_string(),
            });
            continue;
        };

        let remove_res = if candidate.category == "worktree" {
            if !allow_dirty && is_worktree_dirty(&canon) {
                Err("Worktree gained uncommitted changes before removal.".to_string())
            } else if canon.join(".git").exists() {
                let mut args = vec!["-C", &scan.root, "worktree", "remove"];
                if allow_dirty {
                    args.push("--force");
                }
                let target_str = canon.to_string_lossy().to_string();
                args.push(&target_str);
                match Command::new("git").args(&args).output() {
                    Ok(out) if out.status.success() => {
                        pruned_worktree = true;
                        Ok(())
                    }
                    Ok(out) => {
                        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                        Err(if stderr.is_empty() {
                            "git worktree remove failed".to_string()
                        } else {
                            stderr
                        })
                    }
                    Err(e) => Err(format!("Failed to execute git worktree remove: {e}")),
                }
            } else {
                // Only remove unregistered orphaned directory lacking a .git worktree link.
                std::fs::remove_dir_all(&canon).map_err(|e| format!("Removal failed: {e}"))
            }
        } else {
            std::fs::remove_dir_all(&canon).map_err(|e| format!("Removal failed: {e}"))
        };

        match remove_res {
            Ok(()) => {
                freed_bytes = freed_bytes.saturating_add(candidate.size_bytes);
                removed_ids.push(candidate.id);
            }
            Err(reason) => {
                skipped.push(CleanupSkippedItem {
                    id: candidate.id,
                    reason,
                });
            }
        }
    }

    if pruned_worktree {
        let _ = Command::new("git")
            .args(["-C", &scan.root, "worktree", "prune"])
            .output();
    }

    Ok(WorkspaceCleanupResult {
        removed_ids,
        skipped,
        freed_bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TestDir(PathBuf);
    impl TestDir {
        fn new() -> Self {
            let p = std::env::temp_dir().join(format!("mo-clean-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&p).unwrap();
            Self(p)
        }
        fn path(&self) -> &Path {
            &self.0
        }
    }
    impl Drop for TestDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn scans_cache_and_cleans_only_selected_ids() {
        let dir = TestDir::new();
        let root = dir.path();

        let vite_cache = root.join("node_modules/.cache");
        let dist_dir = root.join("apps/web/dist");
        let src_dir = root.join("src");
        std::fs::create_dir_all(&vite_cache).unwrap();
        std::fs::create_dir_all(&dist_dir).unwrap();
        std::fs::create_dir_all(&src_dir).unwrap();

        std::fs::write(vite_cache.join("bundle.bin"), vec![b'a'; 2048]).unwrap();
        std::fs::write(dist_dir.join("index.js"), vec![b'b'; 1024]).unwrap();
        std::fs::write(src_dir.join("main.ts"), "export const x = 1;").unwrap();

        let scan = scan_workspace_cleanup(root).unwrap();
        assert_eq!(scan.candidates.len(), 2);
        assert_eq!(scan.total_reclaimable_bytes, 3072);
        assert!(scan.candidates.iter().all(|c| c.safe_default));

        let res = execute_workspace_cleanup(root, &["cache:node_modules/.cache".to_string()], false)
            .unwrap();
        assert_eq!(res.removed_ids, vec!["cache:node_modules/.cache".to_string()]);
        assert_eq!(res.freed_bytes, 2048);
        assert!(!vite_cache.exists());
        assert!(dist_dir.exists());
        assert!(src_dir.join("main.ts").exists());
    }

    #[test]
    fn ignores_symlinks_and_skips_dirty_or_failed_worktrees() {
        let dir = TestDir::new();
        let root = dir.path();

        let outside = TestDir::new();
        std::fs::write(outside.path().join("keep.txt"), "do not touch").unwrap();

        #[cfg(unix)]
        {
            std::fs::create_dir_all(root.join("node_modules")).unwrap();
            std::os::unix::fs::symlink(outside.path(), root.join("node_modules/.cache")).unwrap();
        }

        // Unregistered worktree with a `.git` file that fails `git worktree remove` must be skipped, not rm -rf'd
        let fake_wt = root.join(".mateone-worktrees/dirty-wt");
        std::fs::create_dir_all(&fake_wt).unwrap();
        std::fs::write(fake_wt.join(".git"), "gitdir: /nonexistent").unwrap();
        std::fs::write(fake_wt.join("wip.rs"), "pub fn wip() {}").unwrap();

        let scan = scan_workspace_cleanup(root).unwrap();
        assert!(!scan.candidates.iter().any(|c| c.id == "cache:node_modules/.cache"));
        let wt_cand = scan
            .candidates
            .iter()
            .find(|c| c.category == "worktree")
            .expect("worktree candidate");
        assert!(!wt_cand.safe_default);

        let res = execute_workspace_cleanup(root, std::slice::from_ref(&wt_cand.id), false).unwrap();
        assert!(res.removed_ids.is_empty());
        assert_eq!(res.skipped.len(), 1);
        assert!(fake_wt.join("wip.rs").exists());
        assert!(outside.path().join("keep.txt").exists());
    }
}
