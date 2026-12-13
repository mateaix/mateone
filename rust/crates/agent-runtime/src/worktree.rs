use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum GitError {
    #[error("git command failed: {0}")]
    CommandFailed(String),
    #[error("invalid worktree branch or path: {0}")]
    InvalidInput(String),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitContext {
    pub repo_root: String,
    pub branch: String,
    pub head_commit: String,
    pub dirty: bool,
    pub changed_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorktreeInfo {
    pub path: String,
    pub head: String,
    pub branch: Option<String>,
    pub bare: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitSnapshot {
    pub head_commit: String,
    pub stash_ref: Option<String>,
    pub dirty: bool,
    pub changed_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeMergeResult {
    pub branch: String,
    pub target_branch: String,
    pub merged: bool,
    pub committed_changes: bool,
    pub cleaned_up: bool,
    pub summary: String,
}

fn run_git(repo_dir: &Path, args: &[&str]) -> Result<String, GitError> {
    let output = Command::new("git")
        .arg("-C")
        .arg(repo_dir)
        .args(args)
        .output()?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(GitError::CommandFailed(stderr));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

pub fn inspect_git_context(repo_dir: &Path) -> Result<GitContext, GitError> {
    let repo_root = run_git(repo_dir, &["rev-parse", "--show-toplevel"])?;
    let branch = run_git(repo_dir, &["rev-parse", "--abbrev-ref", "HEAD"])
        .unwrap_or_else(|_| "HEAD".into());
    let head_commit = run_git(repo_dir, &["rev-parse", "--short", "HEAD"])
        .unwrap_or_else(|_| "unborn".into());
    let status = run_git(repo_dir, &["status", "--porcelain"])?;
    let changed_files: Vec<String> = status
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| l.get(3..).unwrap_or(l).trim().to_string())
        .collect();
    let dirty = !changed_files.is_empty();
    Ok(GitContext {
        repo_root,
        branch,
        head_commit,
        dirty,
        changed_files,
    })
}

pub fn git_diff_text(repo_dir: &Path, staged: bool) -> Result<String, GitError> {
    if staged {
        run_git(repo_dir, &["diff", "--cached"])
    } else {
        run_git(repo_dir, &["diff"])
    }
}

pub fn list_worktrees(repo_dir: &Path) -> Result<Vec<WorktreeInfo>, GitError> {
    let raw = run_git(repo_dir, &["worktree", "list", "--porcelain"])?;
    let mut results = Vec::new();
    let mut path = String::new();
    let mut head = String::new();
    let mut branch: Option<String> = None;
    let mut bare = false;

    for line in raw.lines().chain(std::iter::once("")) {
        if line.trim().is_empty() {
            if !path.is_empty() {
                results.push(WorktreeInfo {
                    path: std::mem::take(&mut path),
                    head: std::mem::take(&mut head),
                    branch: branch.take(),
                    bare,
                });
                bare = false;
            }
            continue;
        }
        if let Some(v) = line.strip_prefix("worktree ") {
            path = v.to_string();
        } else if let Some(v) = line.strip_prefix("HEAD ") {
            head = v.to_string();
        } else if let Some(v) = line.strip_prefix("branch ") {
            branch = Some(v.trim_start_matches("refs/heads/").to_string());
        } else if line == "bare" {
            bare = true;
        }
    }
    Ok(results)
}

pub fn create_worktree(
    repo_dir: &Path,
    worktree_path: &Path,
    branch_name: &str,
) -> Result<WorktreeInfo, GitError> {
    if branch_name.trim().is_empty()
        || branch_name.contains("..")
        || branch_name.starts_with('-')
    {
        return Err(GitError::InvalidInput(branch_name.to_string()));
    }
    let path_str = worktree_path
        .to_str()
        .ok_or_else(|| GitError::InvalidInput("non-utf8 path".into()))?;
    run_git(
        repo_dir,
        &["worktree", "add", "-b", branch_name, path_str],
    )?;
    let head = run_git(worktree_path, &["rev-parse", "HEAD"])?;
    Ok(WorktreeInfo {
        path: path_str.to_string(),
        head,
        branch: Some(branch_name.to_string()),
        bare: false,
    })
}

pub fn remove_worktree(repo_dir: &Path, worktree_path: &Path, force: bool) -> Result<(), GitError> {
    let path_str = worktree_path
        .to_str()
        .ok_or_else(|| GitError::InvalidInput("non-utf8 path".into()))?;
    if force {
        run_git(repo_dir, &["worktree", "remove", "--force", path_str])?;
    } else {
        run_git(repo_dir, &["worktree", "remove", path_str])?;
    }
    Ok(())
}

/// Captures a non-destructive snapshot of the current working tree using `git stash create`.
pub fn capture_snapshot(repo_dir: &Path) -> Result<GitSnapshot, GitError> {
    let ctx = inspect_git_context(repo_dir)?;
    let stash = run_git(repo_dir, &["stash", "create"]).ok().filter(|s| !s.is_empty());
    Ok(GitSnapshot {
        head_commit: ctx.head_commit,
        stash_ref: stash,
        dirty: ctx.dirty,
        changed_count: ctx.changed_files.len(),
    })
}

pub fn canonical_repo_path(path: &str) -> PathBuf {
    PathBuf::from(path)
}

pub fn create_isolated_session_worktree(
    repo_dir: &Path,
    slug: &str,
) -> Result<WorktreeInfo, GitError> {
    let ctx = inspect_git_context(repo_dir)?;
    let repo_root = PathBuf::from(&ctx.repo_root);
    let sanitized: String = slug
        .trim()
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '-' })
        .collect::<String>()
        .trim_matches('-')
        .chars()
        .take(24)
        .collect();
    let stem = if sanitized.is_empty() {
        "session".to_string()
    } else {
        sanitized
    };
    let short4 = &uuid::Uuid::new_v4().simple().to_string()[..4];
    let dir_name = format!("{stem}-{short4}");
    let branch_name = format!("mateone/{dir_name}");
    let wt_base = repo_root.join(".mateone-worktrees");
    std::fs::create_dir_all(&wt_base)?;
    let wt_path = wt_base.join(&dir_name);
    create_worktree(&repo_root, &wt_path, &branch_name)
}

/// Commits any pending changes in `worktree_path`, merges its branch into `repo_dir`'s active branch,
/// and optionally cleans up the worktree directory and branch.
pub fn merge_worktree_into_main(
    repo_dir: &Path,
    worktree_path: &Path,
    commit_message: Option<&str>,
    cleanup: bool,
) -> Result<WorktreeMergeResult, GitError> {
    if !worktree_path.exists() {
        return Err(GitError::InvalidInput(format!(
            "worktree path does not exist: {}",
            worktree_path.display()
        )));
    }
    let ctx = inspect_git_context(repo_dir)?;
    let repo_root = PathBuf::from(&ctx.repo_root);
    let wt_branch = run_git(worktree_path, &["rev-parse", "--abbrev-ref", "HEAD"])?;
    if wt_branch == "HEAD" || wt_branch.trim().is_empty() {
        return Err(GitError::InvalidInput(
            "detached HEAD worktree cannot be auto-merged by branch".into(),
        ));
    }
    if wt_branch == ctx.branch {
        return Err(GitError::InvalidInput(format!(
            "worktree is already on active branch {wt_branch}"
        )));
    }

    let wt_status = run_git(worktree_path, &["status", "--porcelain"])?;
    let mut committed_changes = false;
    if !wt_status.trim().is_empty() {
        run_git(worktree_path, &["add", "-A"])?;
        let msg = commit_message
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("chore(orca): worker changes from {wt_branch}"));
        run_git(worktree_path, &["commit", "-m", &msg])?;
        committed_changes = true;
    }

    let merge_msg = commit_message
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("Merge Orca worker branch {wt_branch}"));
    run_git(&repo_root, &["merge", "--no-ff", &wt_branch, "-m", &merge_msg])?;

    let mut cleaned_up = false;
    if cleanup {
        remove_worktree(&repo_root, worktree_path, true)?;
        let _ = run_git(&repo_root, &["branch", "-d", &wt_branch]);
        cleaned_up = true;
    }

    Ok(WorktreeMergeResult {
        branch: wt_branch.clone(),
        target_branch: ctx.branch.clone(),
        merged: true,
        committed_changes,
        cleaned_up,
        summary: format!(
            "Merged branch {} into {}{}",
            wt_branch,
            ctx.branch,
            if cleaned_up { " and removed worktree" } else { "" }
        ),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn git_context_worktree_lifecycle_and_snapshot() {
        let base = std::env::temp_dir().join(format!(
            "mateone_git_test_{}",
            uuid::Uuid::new_v4().simple()
        ));
        let repo = base.join("repo");
        let wt = base.join("wt-feature");
        fs::create_dir_all(&repo).unwrap();

        run_git(&repo, &["init"]).unwrap();
        run_git(&repo, &["config", "user.email", "ci@mate.vip"]).unwrap();
        run_git(&repo, &["config", "user.name", "MateOne CI"]).unwrap();
        fs::write(repo.join("README.md"), "# Demo\n").unwrap();
        run_git(&repo, &["add", "."]).unwrap();
        run_git(&repo, &["commit", "-m", "init"]).unwrap();

        let ctx = inspect_git_context(&repo).unwrap();
        assert!(!ctx.dirty);

        // Create & list & remove isolated worktree
        let created = create_worktree(&repo, &wt, "feat/wt-test").unwrap();
        assert_eq!(created.branch.as_deref(), Some("feat/wt-test"));
        let wts = list_worktrees(&repo).unwrap();
        assert_eq!(wts.len(), 2);

        // Dirty file produces diff + snapshot
        fs::write(repo.join("README.md"), "# Demo v2\n").unwrap();
        let diff = git_diff_text(&repo, false).unwrap();
        assert!(diff.contains("+") && diff.contains("Demo v2"));
        let snap = capture_snapshot(&repo).unwrap();
        assert!(snap.dirty);
        assert_eq!(snap.changed_count, 1);

        remove_worktree(&repo, &wt, true).unwrap();
        assert_eq!(list_worktrees(&repo).unwrap().len(), 1);

        // Create worktree -> write new file -> merge_worktree_into_main cleanly merges & cleans up
        let wt2 = base.join("wt-merge");
        create_worktree(&repo, &wt2, "feat/wt-merge").unwrap();
        fs::write(wt2.join("WORKER.md"), "orca worker output\n").unwrap();
        let merged = merge_worktree_into_main(&repo, &wt2, Some("feat: add worker doc"), true).unwrap();
        assert!(merged.merged);
        assert!(merged.committed_changes);
        assert!(merged.cleaned_up);
        assert!(repo.join("WORKER.md").exists());
        assert_eq!(list_worktrees(&repo).unwrap().len(), 1);
        let _ = fs::remove_dir_all(&base);
    }
}
