use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use thiserror::Error;

const GIT_READ_TIMEOUT: Duration = Duration::from_secs(5);
const GIT_WRITE_TIMEOUT: Duration = Duration::from_secs(30);
const GIT_TIMEOUT_COOLDOWN: Duration = Duration::from_secs(60);

static GIT_TIMEOUT_COOLDOWNS: OnceLock<Mutex<HashMap<PathBuf, Instant>>> = OnceLock::new();

#[derive(Debug, Error)]
pub enum GitError {
    #[error("git command failed: {0}")]
    CommandFailed(String),
    #[error("git command timed out: {0}")]
    TimedOut(String),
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeCleanupResult {
    pub cleaned: bool,
    pub reason: String,
    pub branch_deleted: bool,
}

fn cooldown_map() -> &'static Mutex<HashMap<PathBuf, Instant>> {
    GIT_TIMEOUT_COOLDOWNS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn check_read_cooldown(repo_dir: &Path) -> Option<u64> {
    let Ok(mut guard) = cooldown_map().lock() else {
        return None;
    };
    let now = Instant::now();
    if let Some(until) = guard.get(repo_dir).copied() {
        if now < until {
            return Some((until - now).as_secs().max(1));
        }
        guard.remove(repo_dir);
    }
    None
}

fn record_timeout_cooldown(repo_dir: &Path) {
    if let Ok(mut guard) = cooldown_map().lock() {
        guard.insert(repo_dir.to_path_buf(), Instant::now() + GIT_TIMEOUT_COOLDOWN);
    }
}

pub fn run_git_with_timeout(
    repo_dir: &Path,
    args: &[&str],
    timeout: Duration,
    is_read_probe: bool,
) -> Result<String, GitError> {
    if is_read_probe {
        if let Some(rem) = check_read_cooldown(repo_dir) {
            return Err(GitError::TimedOut(format!(
                "git read probe skipped during {rem}s cooldown for {}",
                repo_dir.display()
            )));
        }
    }

    let mut child = Command::new("git")
        .arg("-C")
        .arg(repo_dir)
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;

    let mut stdout_pipe = child.stdout.take();
    let mut stderr_pipe = child.stderr.take();
    let out_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(ref mut p) = stdout_pipe {
            let _ = p.read_to_end(&mut buf);
        }
        buf
    });
    let err_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(ref mut p) = stderr_pipe {
            let _ = p.read_to_end(&mut buf);
        }
        buf
    });

    let start = Instant::now();
    let mut polls: u32 = 0;
    let status = loop {
        if let Some(st) = child.try_wait()? {
            break st;
        }
        if start.elapsed() >= timeout {
            let _ = child.kill();
            let _ = child.wait();
            if is_read_probe {
                record_timeout_cooldown(repo_dir);
            }
            return Err(GitError::TimedOut(format!(
                "git {} timed out after {}s",
                args.join(" "),
                timeout.as_secs()
            )));
        }
        polls = polls.saturating_add(1);
        let sleep_ms = if polls <= 10 {
            1
        } else if polls <= 30 {
            4
        } else {
            15
        };
        std::thread::sleep(Duration::from_millis(sleep_ms));
    };

    let stdout = out_handle.join().unwrap_or_default();
    let stderr = err_handle.join().unwrap_or_default();
    if !status.success() {
        let stderr_text = String::from_utf8_lossy(&stderr).trim().to_string();
        return Err(GitError::CommandFailed(stderr_text));
    }
    Ok(String::from_utf8_lossy(&stdout).trim().to_string())
}

fn run_git(repo_dir: &Path, args: &[&str]) -> Result<String, GitError> {
    let is_probe = matches!(
        args.first().copied(),
        Some("rev-parse" | "status" | "diff" | "worktree")
    ) && args.get(1).copied() != Some("add")
        && args.get(1).copied() != Some("remove");
    let timeout = if is_probe {
        GIT_READ_TIMEOUT
    } else {
        GIT_WRITE_TIMEOUT
    };
    run_git_with_timeout(repo_dir, args, timeout, is_probe)
}

pub fn cleanup_worktree_safe(
    repo_dir: &Path,
    worktree_path: &Path,
    force: bool,
) -> Result<WorktreeCleanupResult, GitError> {
    if !worktree_path.exists() {
        let _ = run_git(repo_dir, &["worktree", "prune"]);
        return Ok(WorktreeCleanupResult {
            cleaned: false,
            reason: "not_found".to_string(),
            branch_deleted: false,
        });
    }

    let status = run_git(worktree_path, &["status", "--porcelain"])?;
    if !status.trim().is_empty() && !force {
        return Ok(WorktreeCleanupResult {
            cleaned: false,
            reason: "dirty_kept".to_string(),
            branch_deleted: false,
        });
    }

    let branch = run_git(worktree_path, &["rev-parse", "--abbrev-ref", "HEAD"])
        .ok()
        .filter(|b| !b.is_empty() && b != "HEAD");
    remove_worktree(repo_dir, worktree_path, force || status.trim().is_empty())?;
    let mut branch_deleted = false;
    if let Some(br) = branch {
        if br.starts_with("mateone/") || br.starts_with("feat/") || br.starts_with("orca/") {
            branch_deleted = run_git(repo_dir, &["branch", "-d", &br]).is_ok();
        }
    }
    Ok(WorktreeCleanupResult {
        cleaned: true,
        reason: "cleaned".to_string(),
        branch_deleted,
    })
}

fn parse_porcelain_v2_context(raw: &str) -> (String, String, Vec<String>) {
    let mut branch = "HEAD".to_string();
    let mut head_commit = "unborn".to_string();
    let mut changed_files = Vec::new();

    for line in raw.lines() {
        if let Some(oid) = line.strip_prefix("# branch.oid ") {
            let oid = oid.trim();
            head_commit = if oid == "(initial)" || oid.is_empty() {
                "unborn".to_string()
            } else {
                oid.chars().take(7).collect()
            };
        } else if let Some(head) = line.strip_prefix("# branch.head ") {
            let head = head.trim();
            branch = if head == "(detached)" || head.is_empty() {
                "HEAD".to_string()
            } else {
                head.to_string()
            };
        } else if line.starts_with("1 ") {
            // `1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>`
            if let Some(path) = line.splitn(9, ' ').nth(8) {
                let p = path.trim();
                if !p.is_empty() {
                    changed_files.push(p.to_string());
                }
            }
        } else if line.starts_with("2 ") {
            // `2 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <X><score> <path><sep><origPath>`
            if let Some(rest) = line.splitn(10, ' ').nth(9) {
                let p = rest.split('\t').next().unwrap_or(rest).trim();
                if !p.is_empty() {
                    changed_files.push(p.to_string());
                }
            }
        } else if line.starts_with("u ") {
            // `u <XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>`
            if let Some(path) = line.splitn(11, ' ').nth(10) {
                let p = path.trim();
                if !p.is_empty() {
                    changed_files.push(p.to_string());
                }
            }
        } else if let Some(path) = line.strip_prefix("? ") {
            let p = path.trim();
            if !p.is_empty() {
                changed_files.push(p.to_string());
            }
        }
    }

    (branch, head_commit, changed_files)
}

pub fn inspect_git_context(repo_dir: &Path) -> Result<GitContext, GitError> {
    let repo_root = run_git(repo_dir, &["rev-parse", "--show-toplevel"])?;
    let status = run_git(repo_dir, &["status", "--porcelain=v2", "--branch"])?;
    let (branch, head_commit, changed_files) = parse_porcelain_v2_context(&status);
    let dirty = !changed_files.is_empty();
    Ok(GitContext {
        repo_root,
        branch,
        head_commit,
        dirty,
        changed_files,
    })
}

const MAX_UNTRACKED_DIFF_FILES: usize = 30;
const MAX_UNTRACKED_FILE_BYTES: usize = 64 * 1024;
const MAX_TOTAL_DIFF_BYTES: usize = 512 * 1024;
const DIFF_TRUNCATION_NOTICE: &str =
    "\n... (diff truncated at 512 KiB; open Git Studio for full per-file diff)\n";

fn truncate_diff_at_line_boundary(buf: &mut String, max_bytes: usize) -> bool {
    if buf.len() <= max_bytes {
        return false;
    }
    let mut cut = max_bytes;
    while cut > 0 && !buf.is_char_boundary(cut) {
        cut -= 1;
    }
    if let Some(nl) = buf[..cut].rfind('\n') {
        cut = nl + 1;
    }
    buf.truncate(cut);
    buf.push_str(DIFF_TRUNCATION_NOTICE);
    true
}

pub fn git_diff_text(repo_dir: &Path, staged: bool) -> Result<String, GitError> {
    if staged {
        let mut diff = run_git(repo_dir, &["diff", "--cached"])?;
        truncate_diff_at_line_boundary(&mut diff, MAX_TOTAL_DIFF_BYTES);
        return Ok(diff);
    }
    let mut diff = run_git(repo_dir, &["diff"])?;
    if truncate_diff_at_line_boundary(&mut diff, MAX_TOTAL_DIFF_BYTES) {
        return Ok(diff);
    }
    let untracked = match run_git(repo_dir, &["ls-files", "--others", "--exclude-standard"]) {
        Ok(out) => out,
        Err(_) => return Ok(diff),
    };
    let root = run_git(repo_dir, &["rev-parse", "--show-toplevel"])
        .map(PathBuf::from)
        .unwrap_or_else(|_| repo_dir.to_path_buf());
    for rel in untracked
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .take(MAX_UNTRACKED_DIFF_FILES)
    {
        if diff.len() >= MAX_TOTAL_DIFF_BYTES {
            diff.push_str(DIFF_TRUNCATION_NOTICE);
            break;
        }
        let full = root.join(rel);
        let Ok(meta) = std::fs::metadata(&full) else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let Ok(mut bytes) = std::fs::read(&full) else {
            continue;
        };
        let truncated = bytes.len() > MAX_UNTRACKED_FILE_BYTES;
        if truncated {
            bytes.truncate(MAX_UNTRACKED_FILE_BYTES);
        }
        if !diff.is_empty() && !diff.ends_with('\n') {
            diff.push('\n');
        }
        diff.push_str(&format!("diff --git a/{rel} b/{rel}\nnew file mode 100644\n"));
        if bytes.contains(&0u8) {
            diff.push_str(&format!("Binary files /dev/null and b/{rel} differ\n"));
            continue;
        }
        let text = String::from_utf8_lossy(&bytes);
        if text.is_empty() {
            continue;
        }
        let lines: Vec<&str> = text.lines().collect();
        diff.push_str(&format!(
            "--- /dev/null\n+++ b/{rel}\n@@ -0,0 +1,{} @@\n",
            lines.len()
        ));
        for line in lines {
            diff.push('+');
            diff.push_str(line);
            diff.push('\n');
        }
        if truncated {
            diff.push_str("+... (truncated at 64 KiB)\n");
        }
        if truncate_diff_at_line_boundary(&mut diff, MAX_TOTAL_DIFF_BYTES) {
            break;
        }
    }
    Ok(diff)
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
        let msg = format!("保存隔离副本快照 ({wt_branch})");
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

        // Dirty tracked file + untracked file both appear in diff + snapshot
        fs::write(repo.join("README.md"), "# Demo v2\n").unwrap();
        fs::write(repo.join("NOTES.md"), "line one\nline two\n").unwrap();
        let diff = git_diff_text(&repo, false).unwrap();
        assert!(diff.contains("+") && diff.contains("Demo v2"));
        assert!(diff.contains("diff --git a/NOTES.md b/NOTES.md"));
        assert!(diff.contains("new file mode 100644"));
        assert!(diff.contains("+line one"));
        let snap = capture_snapshot(&repo).unwrap();
        assert!(snap.dirty);
        assert_eq!(snap.changed_count, 2);
        let _ = fs::remove_file(repo.join("NOTES.md"));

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
        let merge_subject = run_git(&repo, &["show", "--format=%s", "--no-patch", "HEAD"]).unwrap();
        let wt_commit_subject =
            run_git(&repo, &["show", "--format=%s", "--no-patch", "HEAD^2"]).unwrap();
        assert_eq!(merge_subject, "feat: add worker doc");
        assert!(wt_commit_subject.contains("保存隔离副本快照"));
        assert_ne!(merge_subject, wt_commit_subject);
        assert_eq!(list_worktrees(&repo).unwrap().len(), 1);

        // Safe cleanup preserves dirty worktree when force=false, reclaims clean worktree + branch
        let wt3 = repo.join(".mateone-worktrees/wt-dirty-check");
        std::fs::create_dir_all(wt3.parent().unwrap()).unwrap();
        create_worktree(&repo, &wt3, "mateone/wt-dirty-check").unwrap();
        fs::write(wt3.join("UNCOMMITTED.txt"), "keep me\n").unwrap();
        let kept = cleanup_worktree_safe(&repo, &wt3, false).unwrap();
        assert!(!kept.cleaned);
        assert_eq!(kept.reason, "dirty_kept");
        assert!(wt3.exists());

        fs::remove_file(wt3.join("UNCOMMITTED.txt")).unwrap();
        let cleaned = cleanup_worktree_safe(&repo, &wt3, false).unwrap();
        assert!(cleaned.cleaned);
        assert_eq!(cleaned.reason, "cleaned");
        assert!(cleaned.branch_deleted);
        assert!(!wt3.exists());

        // Truncate oversized diffs cleanly at 512 KiB
        let big_body = "x".repeat(200) + "\n";
        let big_file = big_body.repeat(3000); // ~600 KiB
        fs::write(repo.join("README.md"), &big_file).unwrap();
        let trunc_diff = git_diff_text(&repo, false).unwrap();
        assert!(trunc_diff.len() <= MAX_TOTAL_DIFF_BYTES + DIFF_TRUNCATION_NOTICE.len());
        assert!(trunc_diff.contains("diff truncated at 512 KiB"));

        let _ = fs::remove_dir_all(&base);
    }
}
