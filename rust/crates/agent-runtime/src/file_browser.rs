use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};

use memchr::memchr;
use serde::{Deserialize, Serialize};
use thiserror::Error;

const DEFAULT_IGNORE_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    "build",
    ".next",
    ".cache",
    "__pycache__",
];

const MAX_DEFAULT_READ_BYTES: usize = 512 * 1024;

#[derive(Debug, Error)]
pub enum FileBrowserError {
    #[error("path escapes workspace root")]
    PathTraversal,
    #[error("path not found: {0}")]
    NotFound(String),
    #[error("binary file cannot be read as UTF-8 text")]
    BinaryFile,
    #[error("invalid input: {0}")]
    InvalidInput(String),
    #[error("payload too large: {0}")]
    PayloadTooLarge(String),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DirectoryBrowserEntry {
    pub name: String,
    pub path: String,
    pub is_git_repo: bool,
    #[serde(default)]
    pub is_symlink: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DriveRootEntry {
    pub label: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuickRootEntry {
    pub label: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DirectoryBrowserListing {
    pub current_path: String,
    pub parent_path: Option<String>,
    pub quick_roots: Vec<QuickRootEntry>,
    #[serde(default)]
    pub drives: Vec<DriveRootEntry>,
    pub entries: Vec<DirectoryBrowserEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DirectoryCreateResult {
    pub path: String,
    pub created: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PathStatResult {
    pub path: String,
    pub exists: bool,
    pub is_dir: bool,
    pub is_git_repo: bool,
    pub is_symlink: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SavedImageAttachment {
    pub path: String,
    pub name: String,
    pub mime_type: String,
    pub size_bytes: u64,
}

const MAX_IMAGE_ATTACHMENT_BYTES: usize = 10 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileEntry {
    pub relative_path: String,
    pub name: String,
    pub is_dir: bool,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileReadResult {
    pub relative_path: String,
    pub content: String,
    pub size_bytes: u64,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FuzzyMatch {
    pub relative_path: String,
    pub score: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContentSearchHit {
    pub relative_path: String,
    pub line_number: usize,
    pub line_preview: String,
}

fn canonicalize_root(root: &Path) -> Result<PathBuf, FileBrowserError> {
    fs::canonicalize(root).map_err(|err| {
        if err.kind() == std::io::ErrorKind::NotFound {
            FileBrowserError::NotFound(root.display().to_string())
        } else {
            FileBrowserError::Io(err)
        }
    })
}

/// Resolves `rel_path` strictly inside `root`, rejecting `..` escapes and symlink escapes.
pub fn resolve_confined_path(root: &Path, rel_path: &str) -> Result<PathBuf, FileBrowserError> {
    let canonical_root = canonicalize_root(root)?;
    let rel = Path::new(rel_path);
    if rel.is_absolute() {
        return Err(FileBrowserError::PathTraversal);
    }
    for comp in rel.components() {
        if matches!(comp, Component::ParentDir | Component::RootDir | Component::Prefix(_)) {
            return Err(FileBrowserError::PathTraversal);
        }
    }
    let joined = canonical_root.join(rel);
    if !joined.exists() {
        return Err(FileBrowserError::NotFound(rel_path.to_string()));
    }
    let canonical_target = fs::canonicalize(&joined)?;
    if !canonical_target.starts_with(&canonical_root) {
        return Err(FileBrowserError::PathTraversal);
    }
    Ok(canonical_target)
}

/// Fast binary detection scanning the first 8KB for NUL bytes (matching git & ripgrep heuristics).
pub fn is_probably_binary(bytes: &[u8]) -> bool {
    let sample = &bytes[..bytes.len().min(8192)];
    memchr(0, sample).is_some()
}

fn should_ignore(name: &str, extra_ignores: &[String]) -> bool {
    if DEFAULT_IGNORE_DIRS.contains(&name) {
        return true;
    }
    extra_ignores.iter().any(|p| p == name)
}

fn load_gitignore_names(root: &Path) -> Vec<String> {
    let Ok(text) = fs::read_to_string(root.join(".gitignore")) else {
        return Vec::new();
    };
    text.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#') && !l.starts_with('!'))
        .map(|l| l.trim_end_matches('/').trim_start_matches('/').to_string())
        .collect()
}

/// Lists directory entries (recursively up to `max_depth` and `max_entries`) while respecting ignore rules.
pub fn list_workspace_tree(
    root: &Path,
    max_depth: usize,
    max_entries: usize,
) -> Result<Vec<FileEntry>, FileBrowserError> {
    let canonical_root = canonicalize_root(root)?;
    let extra_ignores = load_gitignore_names(&canonical_root);
    let mut results = Vec::new();
    walk_dir(
        &canonical_root,
        &canonical_root,
        0,
        max_depth,
        max_entries,
        &extra_ignores,
        &mut results,
    )?;
    results.sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
    Ok(results)
}

fn walk_dir(
    root: &Path,
    current: &Path,
    depth: usize,
    max_depth: usize,
    max_entries: usize,
    extra_ignores: &[String],
    out: &mut Vec<FileEntry>,
) -> Result<(), FileBrowserError> {
    if depth > max_depth || out.len() >= max_entries {
        return Ok(());
    }
    let mut entries: Vec<_> = fs::read_dir(current)?.filter_map(Result::ok).collect();
    entries.sort_by_key(|e| e.file_name());

    for entry in entries {
        if out.len() >= max_entries {
            break;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if should_ignore(&name, extra_ignores) {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        let rel = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");
        let is_dir = meta.is_dir();
        out.push(FileEntry {
            relative_path: rel,
            name,
            is_dir,
            size_bytes: if is_dir { 0 } else { meta.len() },
        });
        if is_dir && depth < max_depth {
            walk_dir(root, &path, depth + 1, max_depth, max_entries, extra_ignores, out)?;
        }
    }
    Ok(())
}

/// Reads a UTF-8 text file safely inside `root` with binary detection and truncation cap.
pub fn read_workspace_file(
    root: &Path,
    rel_path: &str,
    max_bytes: Option<usize>,
) -> Result<FileReadResult, FileBrowserError> {
    let target = resolve_confined_path(root, rel_path)?;
    let meta = fs::metadata(&target)?;
    let cap = max_bytes.unwrap_or(MAX_DEFAULT_READ_BYTES);
    let mut file = fs::File::open(&target)?;
    let mut buf = Vec::with_capacity((meta.len() as usize).min(cap));
    file.by_ref().take((cap + 1) as u64).read_to_end(&mut buf)?;

    if is_probably_binary(&buf) {
        return Err(FileBrowserError::BinaryFile);
    }

    let truncated = buf.len() > cap;
    if truncated {
        buf.truncate(cap);
    }
    let content = String::from_utf8_lossy(&buf).to_string();
    Ok(FileReadResult {
        relative_path: rel_path.replace('\\', "/"),
        content,
        size_bytes: meta.len(),
        truncated,
    })
}

/// Orca-grade tiered filename + subsequence path scorer:
/// exact basename (+2000) > exact stem (+1500) > basename prefix (+1000) > basename substring (+500)
/// combined with boundary/consecutive subsequence matching and shallow-path preference.
pub fn fuzzy_score_path(query: &str, candidate: &str) -> Option<i32> {
    let q_str = query.trim().to_lowercase();
    let q: Vec<char> = q_str.chars().collect();
    if q.is_empty() {
        return Some(0);
    }
    let c_str = candidate.to_lowercase();
    let c: Vec<char> = c_str.chars().collect();
    let basename_start = candidate.rfind('/').map(|i| i + 1).unwrap_or(0);
    let basename_lower = &c_str[basename_start..];
    let stem_lower = basename_lower
        .rsplit_once('.')
        .filter(|(stem, _)| !stem.is_empty())
        .map(|(stem, _)| stem)
        .unwrap_or(basename_lower);

    let mut qi = 0usize;
    let mut score = 0i32;
    let mut prev_match: Option<usize> = None;

    for (ci, &ch) in c.iter().enumerate() {
        if ch == q[qi] {
            score += 10;
            if ci == 0 || matches!(c[ci - 1], '/' | '_' | '-' | '.') {
                score += 15;
            }
            if ci >= basename_start {
                score += 8;
            }
            if prev_match == Some(ci.saturating_sub(1)) {
                score += 12;
            }
            prev_match = Some(ci);
            qi += 1;
            if qi == q.len() {
                break;
            }
        }
    }

    if qi != q.len() {
        return None;
    }

    let tier_bonus = if basename_lower == q_str {
        2000
    } else if stem_lower == q_str {
        1500
    } else if basename_lower.starts_with(&q_str) {
        1000
    } else if basename_lower.contains(&q_str) {
        500
    } else {
        0
    };
    let depth = candidate.bytes().filter(|&b| b == b'/').count() as i32;
    Some(score + tier_bonus - (c.len() as i32 / 4) - (depth * 3))
}

pub fn fuzzy_find_files(
    root: &Path,
    query: &str,
    limit: usize,
) -> Result<Vec<FuzzyMatch>, FileBrowserError> {
    let entries = list_workspace_tree(root, 10, 5000)?;
    let mut matches: Vec<FuzzyMatch> = entries
        .into_iter()
        .filter(|e| !e.is_dir)
        .filter_map(|e| {
            fuzzy_score_path(query, &e.relative_path).map(|score| FuzzyMatch {
                relative_path: e.relative_path,
                score,
            })
        })
        .collect();
    matches.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.relative_path.cmp(&b.relative_path)));
    matches.truncate(limit);
    Ok(matches)
}

/// Fast case-insensitive content search across non-binary workspace files.
pub fn search_workspace_content(
    root: &Path,
    needle: &str,
    max_hits: usize,
) -> Result<Vec<ContentSearchHit>, FileBrowserError> {
    if needle.is_empty() {
        return Ok(Vec::new());
    }
    let needle_lower = needle.to_lowercase();
    let entries = list_workspace_tree(root, 10, 3000)?;
    let mut hits = Vec::new();

    for entry in entries {
        if entry.is_dir || entry.size_bytes > MAX_DEFAULT_READ_BYTES as u64 {
            continue;
        }
        let Ok(file) = read_workspace_file(root, &entry.relative_path, Some(MAX_DEFAULT_READ_BYTES)) else {
            continue;
        };
        for (idx, line) in file.content.lines().enumerate() {
            if line.to_lowercase().contains(&needle_lower) {
                hits.push(ContentSearchHit {
                    relative_path: entry.relative_path.clone(),
                    line_number: idx + 1,
                    line_preview: line.chars().take(200).collect(),
                });
                if hits.len() >= max_hits {
                    return Ok(hits);
                }
            }
        }
    }
    Ok(hits)
}

fn resolve_home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
}

fn build_quick_roots() -> Vec<QuickRootEntry> {
    let mut roots: Vec<QuickRootEntry> = Vec::new();
    let mut seen: std::collections::HashSet<PathBuf> = std::collections::HashSet::new();

    if let Some(home) = resolve_home_dir() {
        let candidates: [(&str, PathBuf); 6] = [
            ("Home", home.clone()),
            ("Desktop", home.join("Desktop")),
            ("Documents", home.join("Documents")),
            ("Downloads", home.join("Downloads")),
            ("Codes", home.join("Codes")),
            ("Projects", home.join("Projects")),
        ];
        for (label, path) in candidates {
            if let Ok(canon) = fs::canonicalize(&path) {
                if canon.is_dir() && seen.insert(canon.clone()) {
                    roots.push(QuickRootEntry {
                        label: label.to_string(),
                        path: canon.to_string_lossy().into_owned(),
                    });
                }
            }
        }
    }
    roots
}

fn expand_tilde_path(raw: &str) -> PathBuf {
    let trimmed = raw.trim();
    if trimmed == "~" {
        if let Some(home) = resolve_home_dir() {
            return home;
        }
    } else if let Some(rest) = trimmed
        .strip_prefix("~/")
        .or_else(|| trimmed.strip_prefix("~\\"))
    {
        if let Some(home) = resolve_home_dir() {
            return home.join(rest);
        }
    }
    PathBuf::from(trimmed)
}

#[cfg(windows)]
fn list_windows_drives() -> Vec<DriveRootEntry> {
    let mut drives = Vec::new();
    for letter in b'A'..=b'Z' {
        let root = format!("{}:\\", letter as char);
        let p = Path::new(&root);
        if p.exists() && p.is_dir() {
            drives.push(DriveRootEntry {
                label: format!("{}:", letter as char),
                path: root,
            });
        }
    }
    drives
}

#[cfg(not(windows))]
fn list_windows_drives() -> Vec<DriveRootEntry> {
    Vec::new()
}

/// Lists immediate subdirectories and quick-jump roots for the interactive project folder picker.
pub fn list_directory_browser(
    path: Option<&str>,
    show_hidden: bool,
) -> Result<DirectoryBrowserListing, FileBrowserError> {
    let raw = path.map(str::trim).unwrap_or("");
    let target = if raw.is_empty() || raw == "." {
        std::env::current_dir()
            .ok()
            .or_else(resolve_home_dir)
            .ok_or_else(|| FileBrowserError::NotFound("current directory".to_string()))?
    } else {
        expand_tilde_path(raw)
    };

    if !target.exists() {
        return Err(FileBrowserError::NotFound(target.to_string_lossy().into_owned()));
    }
    let canonical = fs::canonicalize(&target)?;
    if !canonical.is_dir() {
        return Err(FileBrowserError::InvalidInput(format!(
            "not a directory: {}",
            canonical.to_string_lossy()
        )));
    }

    let parent_path = canonical
        .parent()
        .map(|p| p.to_string_lossy().into_owned());

    let mut entries: Vec<DirectoryBrowserEntry> = Vec::new();
    for item in fs::read_dir(&canonical)? {
        let Ok(entry) = item else { continue };
        let name = entry.file_name().to_string_lossy().into_owned();
        if !show_hidden && name.starts_with('.') {
            continue;
        }
        let entry_path = entry.path();
        let Ok(meta) = fs::metadata(&entry_path) else {
            continue;
        };
        if !meta.is_dir() {
            continue;
        }
        let is_symlink = fs::symlink_metadata(&entry_path)
            .map(|m| m.file_type().is_symlink())
            .unwrap_or(false);
        let is_git_repo = entry_path.join(".git").exists();
        entries.push(DirectoryBrowserEntry {
            name,
            path: entry_path.to_string_lossy().into_owned(),
            is_git_repo,
            is_symlink,
        });
    }
    entries.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));

    Ok(DirectoryBrowserListing {
        current_path: canonical.to_string_lossy().into_owned(),
        parent_path,
        quick_roots: build_quick_roots(),
        drives: list_windows_drives(),
        entries,
    })
}

/// Creates a subdirectory (supports nested `a/b`) under an existing parent directory.
pub fn create_directory_browser(
    parent_path: &str,
    folder_name: &str,
) -> Result<DirectoryCreateResult, FileBrowserError> {
    let raw_parent = parent_path.trim();
    let raw_name = folder_name.trim();
    if raw_parent.is_empty() || raw_parent.contains('\0') {
        return Err(FileBrowserError::InvalidInput(
            "parent directory path is required".to_string(),
        ));
    }
    if raw_name.is_empty() || raw_name.contains('\0') {
        return Err(FileBrowserError::InvalidInput(
            "folder name is required".to_string(),
        ));
    }
    if raw_name.starts_with('/') || raw_name.starts_with('\\') {
        return Err(FileBrowserError::InvalidInput(
            "folder name must be relative".to_string(),
        ));
    }
    let rel = Path::new(raw_name);
    let mut has_component = false;
    for comp in rel.components() {
        match comp {
            Component::Normal(_) => {
                has_component = true;
            }
            _ => {
                return Err(FileBrowserError::InvalidInput(
                    "folder name contains invalid path segment".to_string(),
                ));
            }
        }
    }
    if !has_component {
        return Err(FileBrowserError::InvalidInput(
            "folder name is required".to_string(),
        ));
    }
    let base = if raw_parent == "." {
        std::env::current_dir()
            .ok()
            .or_else(resolve_home_dir)
            .ok_or_else(|| FileBrowserError::NotFound("current directory".to_string()))?
    } else {
        expand_tilde_path(raw_parent)
    };
    if !base.exists() {
        return Err(FileBrowserError::NotFound(base.to_string_lossy().into_owned()));
    }
    let canonical_parent = fs::canonicalize(&base)?;
    if !canonical_parent.is_dir() {
        return Err(FileBrowserError::InvalidInput(format!(
            "not a directory: {}",
            canonical_parent.to_string_lossy()
        )));
    }
    let target = canonical_parent.join(rel);
    let existed = target.exists();
    if existed && !target.is_dir() {
        return Err(FileBrowserError::InvalidInput(format!(
            "path exists and is not a directory: {}",
            target.to_string_lossy()
        )));
    }
    fs::create_dir_all(&target)?;
    let resolved = fs::canonicalize(&target).unwrap_or(target);
    Ok(DirectoryCreateResult {
        path: resolved.to_string_lossy().into_owned(),
        created: !existed,
    })
}

/// Checks whether a directory path exists and whether it is a Git repository or symlink.
pub fn stat_directory_browser(path: &str) -> Result<PathStatResult, FileBrowserError> {
    let raw = path.trim();
    if raw.is_empty() {
        return Ok(PathStatResult {
            path: String::new(),
            exists: false,
            is_dir: false,
            is_git_repo: false,
            is_symlink: false,
        });
    }
    let target = if raw == "." {
        std::env::current_dir()
            .ok()
            .or_else(resolve_home_dir)
            .unwrap_or_else(|| PathBuf::from("."))
    } else {
        expand_tilde_path(raw)
    };
    let sym_meta = match fs::symlink_metadata(&target) {
        Ok(m) => m,
        Err(_) => {
            return Ok(PathStatResult {
                path: target.to_string_lossy().into_owned(),
                exists: false,
                is_dir: false,
                is_git_repo: false,
                is_symlink: false,
            });
        }
    };
    let is_symlink = sym_meta.file_type().is_symlink();
    let is_dir = fs::metadata(&target).map(|m| m.is_dir()).unwrap_or(false);
    let resolved = fs::canonicalize(&target).unwrap_or(target);
    let is_git_repo = is_dir && resolved.join(".git").exists();
    Ok(PathStatResult {
        path: resolved.to_string_lossy().into_owned(),
        exists: true,
        is_dir,
        is_git_repo,
        is_symlink,
    })
}

fn extension_for_image_mime(mime_type: &str) -> Result<(&'static str, &'static str), FileBrowserError> {
    match mime_type.trim().to_ascii_lowercase().as_str() {
        "image/png" => Ok(("png", "image/png")),
        "image/jpeg" | "image/jpg" => Ok(("jpg", "image/jpeg")),
        "image/webp" => Ok(("webp", "image/webp")),
        "image/gif" => Ok(("gif", "image/gif")),
        other => Err(FileBrowserError::InvalidInput(format!(
            "unsupported image mime type: {other}"
        ))),
    }
}

fn sanitize_filename_stem(raw_name: &str) -> String {
    let base = Path::new(raw_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("image");
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches(|c| c == '-' || c == '_');
    if trimmed.is_empty() {
        "image".to_string()
    } else {
        trimmed.chars().take(48).collect()
    }
}

/// Validates and persists a pasted/uploaded image attachment under `<base_dir>/uploads/images`.
pub fn save_image_attachment(
    base_dir: &Path,
    filename: &str,
    mime_type: &str,
    data_base64: &str,
) -> Result<SavedImageAttachment, FileBrowserError> {
    use base64::Engine;

    let (ext, normalized_mime) = extension_for_image_mime(mime_type)?;
    let trimmed = data_base64.trim();
    let raw_b64 = if let Some(idx) = trimmed.find(";base64,") {
        &trimmed[idx + ";base64,".len()..]
    } else {
        trimmed
    };
    if raw_b64.is_empty() {
        return Err(FileBrowserError::InvalidInput("empty image payload".to_string()));
    }
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(raw_b64)
        .map_err(|e| FileBrowserError::InvalidInput(format!("invalid base64 payload: {e}")))?;
    if decoded.is_empty() {
        return Err(FileBrowserError::InvalidInput("empty decoded image".to_string()));
    }
    if decoded.len() > MAX_IMAGE_ATTACHMENT_BYTES {
        return Err(FileBrowserError::PayloadTooLarge(format!(
            "image exceeds {} bytes",
            MAX_IMAGE_ATTACHMENT_BYTES
        )));
    }

    let upload_dir = base_dir.join("uploads").join("images");
    fs::create_dir_all(&upload_dir)?;

    let stem = sanitize_filename_stem(filename);
    let short_id = &uuid::Uuid::new_v4().simple().to_string()[..10];
    let saved_name = format!("{stem}-{short_id}.{ext}");
    let dest = upload_dir.join(&saved_name);
    fs::write(&dest, &decoded)?;
    let canonical = fs::canonicalize(&dest).unwrap_or(dest);

    Ok(SavedImageAttachment {
        path: canonical.to_string_lossy().into_owned(),
        name: saved_name,
        mime_type: normalized_mime.to_string(),
        size_bytes: decoded.len() as u64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_path_traversal_and_detects_binary() {
        let dir = std::env::temp_dir().join(format!("mateone_fb_test_{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::write(dir.join("src/main.rs"), "fn main() {\n    println!(\"hello mateone\");\n}\n").unwrap();
        fs::write(dir.join("src/bin.dat"), b"\x00\x01\x02binary").unwrap();
        fs::create_dir_all(dir.join("node_modules/pkg")).unwrap();
        fs::write(dir.join("node_modules/pkg/index.js"), "ignored").unwrap();

        assert!(matches!(
            resolve_confined_path(&dir, "../etc/passwd"),
            Err(FileBrowserError::PathTraversal)
        ));
        assert!(matches!(
            read_workspace_file(&dir, "src/bin.dat", None),
            Err(FileBrowserError::BinaryFile)
        ));

        let tree = list_workspace_tree(&dir, 4, 100).unwrap();
        assert!(tree.iter().any(|e| e.relative_path == "src/main.rs"));
        assert!(!tree.iter().any(|e| e.relative_path.contains("node_modules")));

        let fuzzy = fuzzy_find_files(&dir, "mnrs", 10).unwrap();
        assert_eq!(fuzzy[0].relative_path, "src/main.rs");

        let hits = search_workspace_content(&dir, "mateone", 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].line_number, 2);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn ranks_exact_filename_stem_prefix_and_contains_above_subsequence() {
        let dir = std::env::temp_dir().join(format!(
            "mateone_fb_rank_{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(dir.join("src/routes")).unwrap();
        fs::write(dir.join("src/routes/user.rs"), "// subseq r-o-u-t-e-r\n").unwrap();
        fs::write(dir.join("src/my_router_helper.rs"), "// contains\n").unwrap();
        fs::write(dir.join("src/router_config.rs"), "// prefix\n").unwrap();
        fs::write(dir.join("src/router.rs"), "// exact stem\n").unwrap();
        fs::write(dir.join("router"), "// exact filename\n").unwrap();

        let ranked = fuzzy_find_files(&dir, "router", 10).unwrap();
        let paths: Vec<&str> = ranked.iter().map(|m| m.relative_path.as_str()).collect();
        assert_eq!(paths[0], "router");
        assert_eq!(paths[1], "src/router.rs");
        assert_eq!(paths[2], "src/router_config.rs");
        assert_eq!(paths[3], "src/my_router_helper.rs");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn lists_directories_with_git_badge_and_hidden_toggle() {
        let dir = std::env::temp_dir().join(format!(
            "mateone_dir_browser_{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(dir.join("alpha-repo/.git")).unwrap();
        fs::create_dir_all(dir.join("beta-folder")).unwrap();
        fs::create_dir_all(dir.join(".hidden-dir")).unwrap();
        fs::write(dir.join("plain-file.txt"), "not a dir").unwrap();

        let visible = list_directory_browser(Some(&dir.to_string_lossy()), false).unwrap();
        assert!(visible.parent_path.is_some());
        let names: Vec<&str> = visible.entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, vec!["alpha-repo", "beta-folder"]);
        assert!(visible.entries[0].is_git_repo);
        assert!(!visible.entries[1].is_git_repo);

        let with_hidden = list_directory_browser(Some(&dir.to_string_lossy()), true).unwrap();
        assert!(with_hidden.entries.iter().any(|e| e.name == ".hidden-dir"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn creates_nested_directory_and_rejects_traversal() {
        let dir = std::env::temp_dir().join(format!(
            "mateone_mkdir_test_{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&dir).unwrap();

        let created = create_directory_browser(&dir.to_string_lossy(), "nested/app").unwrap();
        assert!(created.created);
        assert!(Path::new(&created.path).is_dir());

        let again = create_directory_browser(&dir.to_string_lossy(), "nested/app").unwrap();
        assert!(!again.created);

        assert!(matches!(
            create_directory_browser(&dir.to_string_lossy(), "../escape"),
            Err(FileBrowserError::InvalidInput(_))
        ));
        assert!(matches!(
            create_directory_browser(&dir.to_string_lossy(), "/abs/path"),
            Err(FileBrowserError::InvalidInput(_))
        ));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn stats_existing_git_repo_and_missing_path() {
        let dir = std::env::temp_dir().join(format!(
            "mateone_stat_test_{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(dir.join("repo/.git")).unwrap();

        let ok = stat_directory_browser(&dir.join("repo").to_string_lossy()).unwrap();
        assert!(ok.exists);
        assert!(ok.is_dir);
        assert!(ok.is_git_repo);

        let missing = stat_directory_browser(&dir.join("does-not-exist").to_string_lossy()).unwrap();
        assert!(!missing.exists);
        assert!(!missing.is_dir);
        assert!(!missing.is_git_repo);

        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn detects_symlink_directories() {
        let dir = std::env::temp_dir().join(format!(
            "mateone_symlink_test_{}",
            uuid::Uuid::new_v4().simple()
        ));
        let real = dir.join("real-target");
        fs::create_dir_all(&real).unwrap();
        std::os::unix::fs::symlink(&real, dir.join("linked-dir")).unwrap();

        let listing = list_directory_browser(Some(&dir.to_string_lossy()), false).unwrap();
        let linked = listing.entries.iter().find(|e| e.name == "linked-dir").unwrap();
        let normal = listing.entries.iter().find(|e| e.name == "real-target").unwrap();
        assert!(linked.is_symlink);
        assert!(!normal.is_symlink);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn saves_valid_image_attachment_and_rejects_bad_mime_or_oversize() {
        use base64::Engine;

        let dir = std::env::temp_dir().join(format!(
            "mateone_img_attach_{}",
            uuid::Uuid::new_v4().simple()
        ));
        // Minimal valid 1x1 PNG bytes
        let png_bytes: &[u8] = &[
            0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D,
            0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
        ];
        let b64 = format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(png_bytes)
        );
        let saved = save_image_attachment(&dir, "../weird name?.png", "image/png", &b64).unwrap();
        assert!(saved.path.ends_with(".png"));
        assert_eq!(saved.mime_type, "image/png");
        assert_eq!(saved.size_bytes, png_bytes.len() as u64);
        assert!(Path::new(&saved.path).exists());

        assert!(matches!(
            save_image_attachment(&dir, "bad.svg", "image/svg+xml", &b64),
            Err(FileBrowserError::InvalidInput(_))
        ));

        let big = vec![1u8; MAX_IMAGE_ATTACHMENT_BYTES + 1];
        let big_b64 = base64::engine::general_purpose::STANDARD.encode(&big);
        assert!(matches!(
            save_image_attachment(&dir, "big.png", "image/png", &big_b64),
            Err(FileBrowserError::PayloadTooLarge(_))
        ));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn list_workspace_tree_returns_not_found_for_missing_root() {
        let missing = std::env::temp_dir().join(format!(
            "mateone-definitely-missing-dir-{}",
            uuid::Uuid::new_v4().simple()
        ));
        assert!(matches!(
            list_workspace_tree(&missing, 2, 10),
            Err(FileBrowserError::NotFound(_))
        ));
    }
}
