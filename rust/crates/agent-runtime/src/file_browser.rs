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
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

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

/// Resolves `rel_path` strictly inside `root`, rejecting `..` escapes and symlink escapes.
pub fn resolve_confined_path(root: &Path, rel_path: &str) -> Result<PathBuf, FileBrowserError> {
    let canonical_root = fs::canonicalize(root)?;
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
    let canonical_root = fs::canonicalize(root)?;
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
}
