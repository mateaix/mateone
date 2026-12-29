use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use std::time::{Duration, Instant};

use parking_lot::RwLock;

use crate::runner::{
    detect_git_root, ensure_confined_existing_path, ensure_confined_write_path,
    ensure_not_git_metadata, resolve_dir_root, run_git, run_git_raw, validate_rel_path,
    DEFAULT_GIT_TIMEOUT,
};
use crate::status::{cached_file_status, cached_status_maps, read_status};
use crate::types::{
    BlameLine, CodeFileResponse, DirEntryItem, DirectoryListingResponse, FileBlameResponse,
    FileIndexResponse, FileTreeNode, GitStudioError, ProjectTreeResponse, Result,
    SaveCodeFileResponse, SearchCodeResponse, MAX_CODE_FILE_BYTES,
    MAX_INDEX_FILES, MAX_TREE_ENTRIES,
};

const IGNORE_CACHE_TTL: Duration = Duration::from_secs(10);
const INDEX_CACHE_TTL: Duration = Duration::from_secs(15);

static IGNORE_CACHE: LazyLock<RwLock<HashMap<(PathBuf, String), (Instant, HashSet<String>)>>> =
    LazyLock::new(|| RwLock::new(HashMap::new()));
static INDEX_CACHE: LazyLock<RwLock<HashMap<PathBuf, (Instant, Vec<String>, bool)>>> =
    LazyLock::new(|| RwLock::new(HashMap::new()));

/// Invalidates cached file-index and ignore sets for `repo_root` after file/git mutations.
pub fn invalidate_reader_caches(repo_root: &Path) {
    INDEX_CACHE.write().remove(repo_root);
    IGNORE_CACHE.write().retain(|(root, _), _| root != repo_root);
    crate::search::invalidate_search_caches(repo_root);
}

pub(crate) async fn get_cached_repo_files(
    raw_root: &str,
) -> Result<(String, PathBuf, Vec<String>, bool)> {
    let dir = resolve_dir_root(raw_root)?;
    let git_root = detect_git_root(&dir).await;
    let is_git_repo = git_root.is_some();
    let effective_root = git_root.unwrap_or(dir);
    let root_str = effective_root.to_string_lossy().into_owned();

    {
        let guard = INDEX_CACHE.read();
        if let Some((ts, files, trunc)) = guard.get(&effective_root) {
            if ts.elapsed() <= INDEX_CACHE_TTL {
                return Ok((root_str, effective_root, files.clone(), *trunc));
            }
        }
    }

    let mut files: Vec<String> = Vec::new();
    let mut truncated = false;

    if is_git_repo {
        let args = vec![
            "ls-files".to_string(),
            "--cached".to_string(),
            "--others".to_string(),
            "--exclude-standard".to_string(),
            "-z".to_string(),
        ];
        if let Ok(out) = run_git(&effective_root, &args).await {
            if out.exit_code == 0 {
                for rec in out.stdout.split(|&b| b == 0) {
                    if rec.is_empty() {
                        continue;
                    }
                    if files.len() >= MAX_INDEX_FILES {
                        truncated = true;
                        break;
                    }
                    files.push(String::from_utf8_lossy(rec).into_owned());
                }
            }
        }
    } else {
        let eff_clone = effective_root.clone();
        let (walked, trunc) = tokio::task::spawn_blocking(move || {
            let mut acc = Vec::new();
            let mut t = false;
            collect_dir_fallback(&eff_clone, &eff_clone, &mut acc, &mut t, 0);
            (acc, t)
        })
        .await
        .map_err(|e| GitStudioError::Io(std::io::Error::other(e)))?;
        files = walked;
        truncated = trunc;
    }

    {
        let mut guard = INDEX_CACHE.write();
        if guard.len() > 16 {
            guard.retain(|_, (ts, _, _)| ts.elapsed() <= INDEX_CACHE_TTL);
        }
        guard.insert(effective_root.clone(), (Instant::now(), files.clone(), truncated));
    }

    Ok((root_str, effective_root, files, truncated))
}

const SKIP_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    "build",
    ".next",
    ".nuxt",
    ".turbo",
    "__pycache__",
    ".venv",
    "venv",
];

fn detect_language(path: &str) -> Option<String> {
    let lower = path.to_ascii_lowercase();
    let name = lower.rsplit('/').next().unwrap_or(&lower);
    let ext = name.rsplit('.').next().unwrap_or("");
    let lang = match name {
        "dockerfile" => "dockerfile",
        "makefile" => "makefile",
        "cargo.toml" | "cargo.lock" => "toml",
        _ => match ext {
            "rs" => "rust",
            "ts" | "mts" | "cts" => "typescript",
            "tsx" => "typescript",
            "js" | "mjs" | "cjs" => "javascript",
            "jsx" => "javascript",
            "json" | "jsonc" | "json5" => "json",
            "toml" => "toml",
            "yaml" | "yml" => "yaml",
            "md" | "markdown" | "mdx" | "mdown" | "mkd" => "markdown",
            "py" | "pyi" | "pyw" => "python",
            "go" => "go",
            "java" => "java",
            "kt" | "kts" => "kotlin",
            "scala" => "scala",
            "groovy" | "gradle" => "groovy",
            "swift" => "swift",
            "zig" => "zig",
            "dart" => "dart",
            "lua" => "lua",
            "ex" | "exs" => "elixir",
            "c" | "h" => "c",
            "cc" | "cpp" | "cxx" | "hh" | "hpp" | "hxx" => "cpp",
            "m" | "mm" => "objectivec",
            "cs" => "csharp",
            "rb" | "erb" => "ruby",
            "php" => "php",
            "sql" => "sql",
            "graphql" | "gql" => "graphql",
            "proto" => "protobuf",
            "tf" | "tfvars" | "hcl" => "hcl",
            "sh" | "bash" | "zsh" | "fish" => "bash",
            "ps1" | "psm1" => "powershell",
            "cmake" => "cmake",
            "css" | "scss" | "sass" | "less" => "css",
            "html" | "htm" | "svg" | "xml" | "vue" | "svelte" | "astro" | "plist" => "xml",
            "ini" | "cfg" | "conf" | "env" | "properties" => "ini",
            _ => return None,
        },
    };
    Some(lang.to_string())
}

fn status_priority(code: &str) -> u8 {
    match code {
        "U" => 6,
        "D" => 5,
        "M" => 4,
        "R" | "C" => 3,
        "A" => 2,
        "?" => 1,
        _ => 0,
    }
}

fn merge_status(existing: &mut Option<String>, candidate: &str) {
    let take = match existing {
        Some(prev) => status_priority(candidate) > status_priority(prev),
        None => true,
    };
    if take {
        *existing = Some(candidate.to_string());
    }
}

fn collect_dir_fallback(
    root: &Path,
    dir: &Path,
    paths: &mut Vec<String>,
    truncated: &mut bool,
    depth: usize,
) {
    if depth > 14 || *truncated {
        return;
    }
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    let mut entries: Vec<_> = rd.flatten().collect();
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        if paths.len() >= MAX_TREE_ENTRIES {
            *truncated = true;
            return;
        }
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        let path = entry.path();
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_dir() {
            if SKIP_DIRS.contains(&name_str.as_ref()) {
                continue;
            }
            collect_dir_fallback(root, &path, paths, truncated, depth + 1);
        } else if ft.is_file() {
            if let Ok(rel) = path.strip_prefix(root) {
                let s = rel.to_string_lossy().replace('\\', "/");
                if !s.is_empty() {
                    paths.push(s);
                }
            }
        }
    }
}

#[derive(Default)]
struct TreeBuilder {
    dirs: BTreeMap<String, TreeBuilder>,
    files: BTreeMap<String, (String, Option<u64>, Option<String>)>,
    dir_status: Option<String>,
}

impl TreeBuilder {
    fn insert(&mut self, parts: &[&str], full_path: &str, size: Option<u64>, status: Option<&str>) {
        if let Some(st) = status {
            merge_status(&mut self.dir_status, st);
        }
        if parts.is_empty() {
            return;
        }
        if parts.len() == 1 {
            self.files.insert(
                parts[0].to_string(),
                (full_path.to_string(), size, status.map(ToString::to_string)),
            );
            return;
        }
        let child = self.dirs.entry(parts[0].to_string()).or_default();
        child.insert(&parts[1..], full_path, size, status);
    }

    fn into_nodes(self, prefix: &str) -> Vec<FileTreeNode> {
        let mut nodes = Vec::with_capacity(self.dirs.len() + self.files.len());
        // Directories first (sorted)
        for (name, builder) in self.dirs {
            let path = if prefix.is_empty() {
                name.clone()
            } else {
                format!("{prefix}/{name}")
            };
            let git_status = builder.dir_status.clone();
            let children = builder.into_nodes(&path);
            nodes.push(FileTreeNode {
                name,
                path,
                is_dir: true,
                size: None,
                git_status,
                children,
            });
        }
        // Files second (sorted)
        for (name, (full_path, size, git_status)) in self.files {
            nodes.push(FileTreeNode {
                name,
                path: full_path,
                is_dir: false,
                size,
                git_status,
                children: Vec::new(),
            });
        }
        nodes
    }
}

pub async fn list_project_tree(raw_root: &str) -> Result<ProjectTreeResponse> {
    let dir = resolve_dir_root(raw_root)?;
    let git_root = detect_git_root(&dir).await;
    let is_git_repo = git_root.is_some();
    let effective_root = git_root.clone().unwrap_or_else(|| dir.clone());
    let root_str = effective_root.to_string_lossy().into_owned();

    let mut status_map: HashMap<String, String> = HashMap::new();
    if is_git_repo {
        if let Ok(st) = read_status(&root_str).await {
            for e in st.conflicted {
                status_map.insert(e.path, "U".to_string());
            }
            for e in st.unstaged {
                status_map
                    .entry(e.path)
                    .or_insert_with(|| e.kind.short_code().to_string());
            }
            for e in st.staged {
                status_map
                    .entry(e.path)
                    .or_insert_with(|| e.kind.short_code().to_string());
            }
            for e in st.untracked {
                status_map.entry(e.path).or_insert_with(|| "?".to_string());
            }
        }
    }

    let mut file_paths: Vec<String> = Vec::new();
    let mut truncated = false;

    if is_git_repo {
        let args = vec![
            "ls-files".to_string(),
            "--cached".to_string(),
            "--others".to_string(),
            "--exclude-standard".to_string(),
            "-z".to_string(),
        ];
        if let Ok(out) = run_git(&effective_root, &args).await {
            if out.exit_code == 0 {
                for rec in out.stdout.split(|&b| b == 0) {
                    if rec.is_empty() {
                        continue;
                    }
                    if file_paths.len() >= MAX_TREE_ENTRIES {
                        truncated = true;
                        break;
                    }
                    let rel = String::from_utf8_lossy(rec).into_owned();
                    file_paths.push(rel);
                }
            }
        }
    }

    if file_paths.is_empty() {
        collect_dir_fallback(&effective_root, &effective_root, &mut file_paths, &mut truncated, 0);
    }

    let mut builder = TreeBuilder::default();
    let mut total_files = 0usize;
    for rel in &file_paths {
        let normalized = rel.replace('\\', "/");
        if normalized.starts_with(".git/") || normalized == ".git" {
            continue;
        }
        let full = effective_root.join(&normalized);
        let size = std::fs::metadata(&full).ok().map(|m| m.len());
        let st = status_map.get(&normalized).map(String::as_str);
        let parts: Vec<&str> = normalized.split('/').filter(|s| !s.is_empty()).collect();
        if !parts.is_empty() {
            builder.insert(&parts, &normalized, size, st);
            total_files += 1;
        }
    }

    Ok(ProjectTreeResponse {
        root_path: root_str,
        is_git_repo,
        total_files,
        truncated,
        nodes: builder.into_nodes(""),
    })
}

/// Parses `git blame --porcelain` output into per-line metadata.
pub fn parse_blame_porcelain(raw: &str) -> Vec<BlameLine> {
    let mut lines: Vec<BlameLine> = Vec::new();
    let mut meta_cache: HashMap<String, (String, i64, String)> = HashMap::new();

    let mut cur_oid = String::new();
    let mut cur_final_line: u32 = 0;
    let mut cur_author = String::new();
    let mut cur_time: i64 = 0;
    let mut cur_summary = String::new();
    let mut in_header = false;

    for raw_line in raw.lines() {
        if raw_line.starts_with('\t') {
            if !cur_oid.is_empty() && cur_final_line > 0 {
                let is_uncommitted = cur_oid.bytes().all(|b| b == b'0');
                let (author, time, summary) = if !cur_author.is_empty() {
                    meta_cache.insert(
                        cur_oid.clone(),
                        (cur_author.clone(), cur_time, cur_summary.clone()),
                    );
                    (cur_author.clone(), cur_time, cur_summary.clone())
                } else if let Some(cached) = meta_cache.get(&cur_oid) {
                    cached.clone()
                } else {
                    (String::new(), 0, String::new())
                };
                let short_oid = if is_uncommitted {
                    "uncommit".to_string()
                } else if cur_oid.len() > 8 {
                    cur_oid[..8].to_string()
                } else {
                    cur_oid.clone()
                };
                lines.push(BlameLine {
                    line: cur_final_line,
                    oid: cur_oid.clone(),
                    short_oid,
                    author: if is_uncommitted {
                        "Not Committed Yet".to_string()
                    } else {
                        author
                    },
                    author_time: time,
                    summary,
                    is_uncommitted,
                });
            }
            cur_oid.clear();
            cur_final_line = 0;
            cur_author.clear();
            cur_time = 0;
            cur_summary.clear();
            in_header = false;
            continue;
        }

        if !in_header {
            let mut parts = raw_line.split_whitespace();
            if let (Some(oid), Some(_orig), Some(final_s)) =
                (parts.next(), parts.next(), parts.next())
            {
                if oid.len() >= 7 && oid.bytes().all(|b| b.is_ascii_hexdigit()) {
                    cur_oid = oid.to_string();
                    cur_final_line = final_s.parse::<u32>().unwrap_or(0);
                    in_header = true;
                }
            }
        } else if let Some(a) = raw_line.strip_prefix("author ") {
            cur_author = a.to_string();
        } else if let Some(t) = raw_line.strip_prefix("author-time ") {
            cur_time = t.parse::<i64>().unwrap_or(0);
        } else if let Some(s) = raw_line.strip_prefix("summary ") {
            cur_summary = s.to_string();
        }
    }

    lines.sort_by_key(|b| b.line);
    lines
}

pub async fn read_code_file(
    raw_root: &str,
    raw_path: &str,
    with_blame: bool,
) -> Result<CodeFileResponse> {
    let dir = resolve_dir_root(raw_root)?;
    let git_root = detect_git_root(&dir).await;
    let effective_root = git_root.clone().unwrap_or_else(|| dir.clone());
    let rel = validate_rel_path(raw_path)?;
    ensure_not_git_metadata(&rel)?;
    let target = ensure_confined_existing_path(&effective_root, &rel)?;
    let meta = std::fs::metadata(&target)?;
    if meta.is_dir() {
        return Err(GitStudioError::InvalidInput("path is a directory".into()));
    }

    let size_bytes = meta.len();
    let target_clone = target.clone();
    let (bytes, truncated, binary) = tokio::task::spawn_blocking(move || -> std::io::Result<_> {
        use std::io::Read;
        let file = std::fs::File::open(&target_clone)?;
        let cap = (MAX_CODE_FILE_BYTES + 1) as u64;
        let mut bytes =
            Vec::with_capacity((size_bytes as usize).min(MAX_CODE_FILE_BYTES + 1));
        file.take(cap).read_to_end(&mut bytes)?;
        let truncated = bytes.len() > MAX_CODE_FILE_BYTES;
        if truncated {
            bytes.truncate(MAX_CODE_FILE_BYTES);
        }
        let binary = memchr::memchr(0, &bytes[..bytes.len().min(8192)]).is_some();
        Ok((bytes, truncated, binary))
    })
    .await
    .map_err(|e| GitStudioError::Io(std::io::Error::other(e)))??;

    let content = if binary {
        String::new()
    } else {
        String::from_utf8_lossy(&bytes).into_owned()
    };
    let line_count = if binary || content.is_empty() {
        0
    } else {
        content.lines().count()
    };
    let language = detect_language(&rel);

    let mut git_status = None;
    let mut blame = Vec::new();
    let mut blame_error = None;

    if let Some(ref g_root) = git_root {
        // O(1) zero-copy cache lookup — never clone map or spawn `git status` on file open!
        git_status = cached_file_status(g_root, &rel);
        if with_blame && !binary {
            let args = vec![
                "blame".to_string(),
                "--porcelain".to_string(),
                "--".to_string(),
                rel.clone(),
            ];
            match run_git_raw(g_root, &args, None, DEFAULT_GIT_TIMEOUT, 4 * 1024 * 1024).await {
                Ok(out) if out.exit_code == 0 => {
                    blame = parse_blame_porcelain(&out.stdout_lossy());
                }
                Ok(out) => {
                    blame_error = Some(if out.stderr.is_empty() {
                        "blame unavailable".to_string()
                    } else {
                        out.stderr
                    });
                }
                Err(e) => {
                    blame_error = Some(e.to_string());
                }
            }
        }
    }

    Ok(CodeFileResponse {
        root_path: effective_root.to_string_lossy().into_owned(),
        path: rel,
        size_bytes,
        line_count,
        binary,
        truncated,
        readonly: binary || truncated || meta.permissions().readonly(),
        content,
        language,
        git_status,
        blame,
        blame_error,
    })
}

/// Dedicated on-demand blame endpoint so opening code files stays <5ms.
pub async fn read_file_blame(raw_root: &str, raw_path: &str) -> Result<FileBlameResponse> {
    let dir = resolve_dir_root(raw_root)?;
    let g_root = detect_git_root(&dir)
        .await
        .ok_or_else(|| GitStudioError::NotAGitRepo(format!("{}", dir.display())))?;
    let rel = validate_rel_path(raw_path)?;
    ensure_not_git_metadata(&rel)?;
    let _target = ensure_confined_existing_path(&g_root, &rel)?;

    let args = vec![
        "blame".to_string(),
        "--porcelain".to_string(),
        "--".to_string(),
        rel.clone(),
    ];
    let out = run_git_raw(&g_root, &args, None, DEFAULT_GIT_TIMEOUT, 4 * 1024 * 1024).await?;
    if out.exit_code != 0 {
        return Ok(FileBlameResponse {
            root_path: g_root.to_string_lossy().into_owned(),
            path: rel,
            blame: Vec::new(),
            blame_error: Some(if out.stderr.is_empty() {
                "blame unavailable".to_string()
            } else {
                out.stderr
            }),
        });
    }
    let text = out.stdout_lossy();
    let blame = tokio::task::spawn_blocking(move || parse_blame_porcelain(&text))
        .await
        .unwrap_or_default();

    Ok(FileBlameResponse {
        root_path: g_root.to_string_lossy().into_owned(),
        path: rel,
        blame,
        blame_error: None,
    })
}

/// Computes `git check-ignore --stdin -z` for a single directory's direct children with a 10s TTL cache.
async fn ignored_children_set(
    repo_root: &Path,
    rel_dir: &str,
    rel_paths: &[String],
) -> HashSet<String> {
    if rel_paths.is_empty() {
        return HashSet::new();
    }
    let cache_key = (repo_root.to_path_buf(), rel_dir.to_string());
    {
        let guard = IGNORE_CACHE.read();
        if let Some((ts, set)) = guard.get(&cache_key) {
            if ts.elapsed() <= IGNORE_CACHE_TTL {
                return set.clone();
            }
        }
    }

    let mut stdin_buf = Vec::with_capacity(rel_paths.len() * 24);
    for p in rel_paths {
        stdin_buf.extend_from_slice(p.as_bytes());
        stdin_buf.push(0);
    }
    let args = vec![
        "check-ignore".to_string(),
        "--stdin".to_string(),
        "-z".to_string(),
    ];
    let mut ignored = HashSet::new();
    if let Ok(out) = run_git_raw(
        repo_root,
        &args,
        Some(&stdin_buf),
        DEFAULT_GIT_TIMEOUT,
        512 * 1024,
    )
    .await
    {
        // exit_code 0 means at least one path ignored, 1 means none ignored.
        if out.exit_code == 0 {
            for rec in out.stdout.split(|&b| b == 0) {
                if !rec.is_empty() {
                    ignored.insert(String::from_utf8_lossy(rec).into_owned());
                }
            }
        }
    }

    let mut guard = IGNORE_CACHE.write();
    if guard.len() > 256 {
        guard.retain(|_, (ts, _)| ts.elapsed() <= IGNORE_CACHE_TTL);
    }
    guard.insert(cache_key, (Instant::now(), ignored.clone()));
    ignored
}

fn compact_single_child_dir(root: &Path, start_rel: &str, start_name: &str) -> Option<(String, String)> {
    let mut cur_rel = start_rel.to_string();
    let mut label_parts = vec![start_name.to_string()];
    for _ in 0..4 {
        let cur_abs = root.join(&cur_rel);
        let Ok(rd) = std::fs::read_dir(&cur_abs) else {
            break;
        };
        let mut only_dir: Option<(String, String)> = None;
        let mut count = 0usize;
        for entry in rd.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name == ".git" || name == ".DS_Store" {
                continue;
            }
            count += 1;
            if count > 1 {
                only_dir = None;
                break;
            }
            let Ok(ft) = entry.file_type() else {
                only_dir = None;
                break;
            };
            if ft.is_dir() {
                let next_rel = format!("{cur_rel}/{name}");
                only_dir = Some((name, next_rel));
            } else {
                only_dir = None;
                break;
            }
        }
        match only_dir {
            Some((name, next_rel)) => {
                label_parts.push(name);
                cur_rel = next_rel;
            }
            None => break,
        }
    }
    if label_parts.len() > 1 {
        Some((cur_rel, label_parts.join("/")))
    } else {
        None
    }
}

/// Fast Zed-style lazy single-directory listing. Never truncates entries regardless of repo size.
pub async fn list_directory(
    raw_root: &str,
    raw_rel: Option<&str>,
) -> Result<DirectoryListingResponse> {
    let dir = resolve_dir_root(raw_root)?;
    let git_root = detect_git_root(&dir).await;
    let is_git_repo = git_root.is_some();
    let effective_root = git_root.clone().unwrap_or_else(|| dir.clone());
    let root_str = effective_root.to_string_lossy().into_owned();

    let rel_clean = match raw_rel.map(str::trim) {
        None | Some("") | Some(".") => String::new(),
        Some(r) => {
            let v = validate_rel_path(r)?;
            ensure_not_git_metadata(&v)?;
            v
        }
    };

    let target_dir = if rel_clean.is_empty() {
        effective_root.clone()
    } else {
        ensure_confined_existing_path(&effective_root, &rel_clean)?
    };

    let rel_for_scan = rel_clean.clone();
    let raw_entries = tokio::task::spawn_blocking(move || -> Result<Vec<(String, String, bool, Option<u64>)>> {
        let rd = std::fs::read_dir(&target_dir)?;
        let mut out = Vec::new();
        for entry in rd.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name == ".git" || name == ".DS_Store" {
                continue;
            }
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            let is_dir = ft.is_dir();
            if !is_dir && !ft.is_file() && !ft.is_symlink() {
                continue;
            }
            let size = if is_dir {
                None
            } else {
                entry.metadata().ok().map(|m| m.len())
            };
            let path = if rel_for_scan.is_empty() {
                name.clone()
            } else {
                format!("{rel_for_scan}/{name}")
            };
            out.push((name, path, is_dir, size));
        }
        Ok(out)
    })
    .await
    .map_err(|e| GitStudioError::Io(std::io::Error::other(e)))??;

    let ignored_set = if let Some(ref g_root) = git_root {
        let paths_only: Vec<String> = raw_entries.iter().map(|(_, p, _, _)| p.clone()).collect();
        ignored_children_set(g_root, &rel_clean, &paths_only).await
    } else {
        HashSet::new()
    };

    let (file_status_map, dir_status_map) = git_root
        .as_ref()
        .map(|g| cached_status_maps(g))
        .unwrap_or_default();

    let eff_root_clone = effective_root.clone();
    let mut entries = tokio::task::spawn_blocking(move || {
        let mut items = Vec::with_capacity(raw_entries.len());
        for (name, path, is_dir, size) in raw_entries {
            let ignored = ignored_set.contains(&path);
            let (compact_path, compact_label) = if is_dir && !ignored {
                match compact_single_child_dir(&eff_root_clone, &path, &name) {
                    Some((cp, cl)) => (Some(cp), Some(cl)),
                    None => (None, None),
                }
            } else {
                (None, None)
            };
            let status_key = compact_path.as_deref().unwrap_or(&path);
            let git_status = if ignored {
                None
            } else if is_dir {
                dir_status_map.get(status_key).cloned()
            } else {
                file_status_map.get(status_key).cloned()
            };
            items.push(DirEntryItem {
                name,
                path,
                is_dir,
                size,
                ignored,
                git_status,
                compact_path,
                compact_label,
            });
        }
        items.sort_by(|a, b| {
            // Zed ordering: non-ignored dirs -> ignored dirs -> non-ignored files -> ignored files
            let rank = |x: &DirEntryItem| match (x.is_dir, x.ignored) {
                (true, false) => 0u8,
                (true, true) => 1u8,
                (false, false) => 2u8,
                (false, true) => 3u8,
            };
            rank(a)
                .cmp(&rank(b))
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        items
    })
    .await
    .map_err(|e| GitStudioError::Io(std::io::Error::other(e)))?;

    // Guarantee stable clean output without artificial truncation.
    entries.shrink_to_fit();

    Ok(DirectoryListingResponse {
        root_path: root_str,
        rel_path: rel_clean,
        is_git_repo,
        entries,
    })
}

fn filter_file_index_slice(
    all_files: &[String],
    raw_truncated: bool,
    query: Option<&str>,
    limit: Option<usize>,
) -> (Vec<String>, bool) {
    let q = query.map(str::trim).unwrap_or("");
    if q.is_empty() {
        return match limit {
            Some(lim) => {
                let cap = lim.clamp(1, 500);
                let slice = all_files.iter().take(cap).cloned().collect();
                (slice, raw_truncated || all_files.len() > cap)
            }
            None => (all_files.to_vec(), raw_truncated),
        };
    }
    let cap = limit.unwrap_or(120).clamp(1, 500);
    let needle = q.to_ascii_lowercase();
    let mut basename_hits = Vec::new();
    let mut path_hits = Vec::new();
    let mut hit_truncated = false;
    for p in all_files {
        let lower = p.to_ascii_lowercase();
        let base = lower.rsplit('/').next().unwrap_or(&lower);
        if base.contains(&needle) {
            if basename_hits.len() < cap {
                basename_hits.push(p.clone());
            } else {
                hit_truncated = true;
                break;
            }
        } else if lower.contains(&needle) {
            if path_hits.len() < cap {
                path_hits.push(p.clone());
            }
        }
    }
    let total_hits = basename_hits.len() + path_hits.len();
    if total_hits > cap {
        hit_truncated = true;
    }
    let mut out = basename_hits;
    let remaining = cap.saturating_sub(out.len());
    if remaining > 0 {
        out.extend(path_hits.into_iter().take(remaining));
    }
    (out, raw_truncated || hit_truncated)
}

/// Ultra-fast flat file path index for `Cmd+P` Quick Open and global filename filter.
/// Zero per-file `stat()` calls; cached in memory for 15s.
pub async fn list_file_index(raw_root: &str) -> Result<FileIndexResponse> {
    list_file_index_filtered(raw_root, None, None).await
}

pub async fn list_file_index_filtered(
    raw_root: &str,
    query: Option<&str>,
    limit: Option<usize>,
) -> Result<FileIndexResponse> {
    let dir = resolve_dir_root(raw_root)?;
    let git_root = detect_git_root(&dir).await;
    let is_git_repo = git_root.is_some();
    let effective_root = git_root.clone().unwrap_or_else(|| dir.clone());
    let root_str = effective_root.to_string_lossy().into_owned();

    {
        let guard = INDEX_CACHE.read();
        if let Some((ts, files, trunc)) = guard.get(&effective_root) {
            if ts.elapsed() <= INDEX_CACHE_TTL {
                let (matched, out_trunc) = filter_file_index_slice(files, *trunc, query, limit);
                return Ok(FileIndexResponse {
                    root_path: root_str,
                    is_git_repo,
                    files: matched,
                    truncated: out_trunc,
                });
            }
        }
    }

    let mut files: Vec<String> = Vec::new();
    let mut truncated = false;

    if is_git_repo {
        let args = vec![
            "ls-files".to_string(),
            "--cached".to_string(),
            "--others".to_string(),
            "--exclude-standard".to_string(),
            "-z".to_string(),
        ];
        if let Ok(out) = run_git(&effective_root, &args).await {
            if out.exit_code == 0 {
                for rec in out.stdout.split(|&b| b == 0) {
                    if rec.is_empty() {
                        continue;
                    }
                    if files.len() >= MAX_INDEX_FILES {
                        truncated = true;
                        break;
                    }
                    files.push(String::from_utf8_lossy(rec).into_owned());
                }
            }
        }
    } else {
        let eff_clone = effective_root.clone();
        let (walked, trunc) = tokio::task::spawn_blocking(move || {
            let mut acc = Vec::new();
            let mut t = false;
            collect_dir_fallback(&eff_clone, &eff_clone, &mut acc, &mut t, 0);
            (acc, t)
        })
        .await
        .map_err(|e| GitStudioError::Io(std::io::Error::other(e)))?;
        files = walked;
        truncated = trunc;
    }

    let (matched, out_trunc) = filter_file_index_slice(&files, truncated, query, limit);
    {
        let mut guard = INDEX_CACHE.write();
        if guard.len() > 16 {
            guard.retain(|_, (ts, _, _)| ts.elapsed() <= INDEX_CACHE_TTL);
        }
        guard.insert(effective_root, (Instant::now(), files, truncated));
    }

    Ok(FileIndexResponse {
        root_path: root_str,
        is_git_repo,
        files: matched,
        truncated: out_trunc,
    })
}

pub async fn save_code_file(
    raw_root: &str,
    raw_path: &str,
    content: &str,
) -> Result<SaveCodeFileResponse> {
    if content.len() > MAX_CODE_FILE_BYTES {
        return Err(GitStudioError::InvalidInput(format!(
            "file exceeds max editable size ({MAX_CODE_FILE_BYTES} bytes)"
        )));
    }
    let dir = resolve_dir_root(raw_root)?;
    let git_root = detect_git_root(&dir).await;
    let effective_root = git_root.unwrap_or(dir);
    let rel = validate_rel_path(raw_path)?;
    let target = ensure_confined_write_path(&effective_root, &rel)?;

    let parent = target
        .parent()
        .ok_or_else(|| GitStudioError::InvalidPath("invalid target parent".into()))?;
    std::fs::create_dir_all(parent)?;

    // Atomic write via sibling temp file + rename.
    let tmp_name = format!(
        ".mateone-tmp-{}-{}",
        std::process::id(),
        chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
    );
    let tmp_path = parent.join(tmp_name);
    std::fs::write(&tmp_path, content.as_bytes())?;
    if let Err(e) = std::fs::rename(&tmp_path, &target) {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(GitStudioError::Io(e));
    }

    crate::status::invalidate_status_cache(&effective_root);
    invalidate_reader_caches(&effective_root);

    Ok(SaveCodeFileResponse {
        root_path: effective_root.to_string_lossy().into_owned(),
        path: rel,
        bytes_written: content.len(),
        line_count: if content.is_empty() {
            0
        } else {
            content.lines().count()
        },
    })
}

pub async fn search_project_code(
    raw_root: &str,
    query: &str,
    case_sensitive: bool,
    limit: Option<usize>,
) -> Result<SearchCodeResponse> {
    crate::search::search_project_code_advanced(&crate::types::AdvancedSearchRequest {
        root: raw_root.to_string(),
        query: query.to_string(),
        case_sensitive,
        whole_word: false,
        is_regex: false,
        include_glob: None,
        exclude_glob: None,
        dir_scope: None,
        context_lines: 0,
        limit,
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filter_file_index_slice_prefers_basename_and_respects_limit() {
        let files = vec![
            "packages/app-utils/src/index.ts".to_string(),
            "src/components/App.tsx".to_string(),
            "docs/app-guide.md".to_string(),
            "src/other/appShell.ts".to_string(),
            "src/unrelated.ts".to_string(),
        ];

        let (hits, trunc) = filter_file_index_slice(&files, false, Some("app"), Some(3));
        assert_eq!(hits.len(), 3);
        assert!(trunc);
        assert_eq!(hits[0], "src/components/App.tsx");
        assert_eq!(hits[1], "docs/app-guide.md");
        assert_eq!(hits[2], "src/other/appShell.ts");

        let (limited, lim_trunc) = filter_file_index_slice(&files, false, None, Some(2));
        assert_eq!(limited.len(), 2);
        assert!(lim_trunc);
        assert_eq!(limited[0], "packages/app-utils/src/index.ts");
    }
}
