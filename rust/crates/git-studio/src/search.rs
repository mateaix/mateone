use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant, UNIX_EPOCH};

use memchr::memmem;
use parking_lot::RwLock;
use regex::RegexBuilder;

use crate::reader::get_cached_repo_files;
use crate::runner::{detect_git_root, resolve_dir_root};
use crate::types::{
    AdvancedSearchRequest, FuzzyFileItem, FuzzyFileSearchResponse, GitStudioError, Result,
    SearchCodeResponse, SearchMatchItem, WorkspaceSymbolItem, WorkspaceSymbolSearchResponse,
    MAX_SEARCH_MATCHES,
};

const SYMBOL_CACHE_TTL: Duration = Duration::from_secs(30);
const CONTENT_CACHE_MAX_BYTES: usize = 48 * 1024 * 1024; // 48 MiB bounded RAM cache
const CONTENT_CACHE_TTL: Duration = Duration::from_secs(60);
const MAX_SEARCH_FILE_BYTES: u64 = 1024 * 1024; // 1 MiB per file cap
const MAX_PREVIEW_CHARS: usize = 240;

#[derive(Debug, Clone)]
struct RawSymbolEntry {
    name: String,
    kind: &'static str,
    path: String,
    line: u32,
    signature: String,
}

#[derive(Debug, Clone)]
struct CachedFileMeta {
    mtime_nanos: u128,
    len: u64,
    last_hit: Instant,
    content: Arc<str>,
}

struct ContentCacheState {
    entries: HashMap<PathBuf, CachedFileMeta>,
    total_bytes: usize,
}

static SYMBOL_CACHE: LazyLock<RwLock<HashMap<PathBuf, (Instant, Vec<RawSymbolEntry>)>>> =
    LazyLock::new(|| RwLock::new(HashMap::new()));

static CONTENT_CACHE: LazyLock<RwLock<ContentCacheState>> = LazyLock::new(|| {
    RwLock::new(ContentCacheState {
        entries: HashMap::new(),
        total_bytes: 0,
    })
});

pub fn invalidate_search_caches(repo_root: &Path) {
    SYMBOL_CACHE.write().remove(repo_root);
    let mut cache = CONTENT_CACHE.write();
    let mut freed = 0usize;
    cache.entries.retain(|path, meta| {
        if path.starts_with(repo_root) {
            freed = freed.saturating_add(meta.content.len());
            false
        } else {
            true
        }
    });
    cache.total_bytes = cache.total_bytes.saturating_sub(freed);
}

const BINARY_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "ico", "bmp", "tiff", "pdf", "zip", "tar", "gz", "bz2",
    "xz", "7z", "rar", "wasm", "exe", "dll", "so", "dylib", "a", "o", "rlib", "class", "jar",
    "pyc", "pyo", "mp3", "mp4", "mov", "avi", "mkv", "wav", "flac", "ogg", "ttf", "otf", "woff",
    "woff2", "eot", "sqlite", "db", "dmg", "pkg", "deb", "rpm", "glb", "gltf", "blend", "psd",
    "sketch", "pptx", "xlsx", "docx",
];

fn is_likely_binary_path(path: &str) -> bool {
    let lower = path.rsplit('/').next().unwrap_or(path);
    let Some((_, ext)) = lower.rsplit_once('.') else {
        return false;
    };
    BINARY_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str())
}

fn is_symbol_file(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    let Some((_, ext)) = name.rsplit_once('.') else {
        return false;
    };
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "rs" | "ts"
            | "tsx"
            | "js"
            | "jsx"
            | "mjs"
            | "cjs"
            | "py"
            | "go"
            | "java"
            | "kt"
            | "kts"
            | "c"
            | "h"
            | "cc"
            | "cpp"
            | "hpp"
            | "cs"
            | "rb"
            | "php"
            | "swift"
            | "vue"
            | "svelte"
    )
}

/// Parses optional trailing `:line` (or `:line:col`) syntax like `GitCodeReader.tsx:128`.
pub fn parse_query_with_line(raw: &str) -> (String, Option<u32>) {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return (String::new(), None);
    }
    if let Some((left, right)) = trimmed.rsplit_once(':') {
        // Check path:line:col first so `src/main.rs:10:5` returns ("src/main.rs", Some(10)).
        if !right.is_empty() && right.bytes().all(|b| b.is_ascii_digit()) {
            if let Some((l2, mid)) = left.rsplit_once(':') {
                if !l2.trim().is_empty()
                    && !mid.is_empty()
                    && mid.bytes().all(|b| b.is_ascii_digit())
                {
                    if let Ok(line) = mid.parse::<u32>() {
                        if line > 0 {
                            return (l2.trim().to_string(), Some(line));
                        }
                    }
                }
            }
            if !left.trim().is_empty() {
                if let Ok(line) = right.parse::<u32>() {
                    if line > 0 {
                        return (left.trim().to_string(), Some(line));
                    }
                }
            }
        }
    }
    (trimmed.to_string(), None)
}

/// Lightweight glob matcher supporting `*`, `?`, and `**`.
fn glob_match(pattern: &str, text: &str) -> bool {
    let p: Vec<char> = pattern.chars().collect();
    let t: Vec<char> = text.chars().collect();
    let (mut pi, mut ti) = (0usize, 0usize);
    let mut star_pi: Option<usize> = None;
    let mut star_ti = 0usize;

    while ti < t.len() {
        if pi < p.len() && (p[pi] == '?' || p[pi].eq_ignore_ascii_case(&t[ti])) {
            pi += 1;
            ti += 1;
        } else if pi < p.len() && p[pi] == '*' {
            // Collapse consecutive '*'
            while pi < p.len() && p[pi] == '*' {
                pi += 1;
            }
            if pi == p.len() {
                return true;
            }
            star_pi = Some(pi);
            star_ti = ti;
        } else if let Some(sp) = star_pi {
            star_ti += 1;
            ti = star_ti;
            pi = sp;
        } else {
            return false;
        }
    }
    while pi < p.len() && p[pi] == '*' {
        pi += 1;
    }
    pi == p.len()
}

/// Matches IDEA-style comma/space separated masks like `*.rs, *.tsx, !*.test.*`.
pub fn matches_glob_patterns(
    path: &str,
    include_glob: Option<&str>,
    exclude_glob: Option<&str>,
) -> bool {
    let base = path.rsplit('/').next().unwrap_or(path);
    let mut includes: Vec<&str> = Vec::new();
    let mut excludes: Vec<&str> = Vec::new();

    if let Some(inc) = include_glob {
        for tok in inc.split([',', ' ', ';']).map(str::trim).filter(|s| !s.is_empty()) {
            if let Some(neg) = tok.strip_prefix('!') {
                if !neg.is_empty() {
                    excludes.push(neg);
                }
            } else {
                includes.push(tok);
            }
        }
    }
    if let Some(exc) = exclude_glob {
        for tok in exc.split([',', ' ', ';']).map(str::trim).filter(|s| !s.is_empty()) {
            let clean = tok.strip_prefix('!').unwrap_or(tok);
            if !clean.is_empty() {
                excludes.push(clean);
            }
        }
    }

    if !includes.is_empty() {
        let hit = includes.iter().any(|pat| {
            if pat.contains('/') {
                glob_match(pat, path)
            } else {
                glob_match(pat, base)
            }
        });
        if !hit {
            return false;
        }
    }

    if excludes.iter().any(|pat| {
        if pat.contains('/') {
            glob_match(pat, path)
        } else {
            glob_match(pat, base)
        }
    }) {
        return false;
    }
    true
}

/// IDEA CamelHumps + multi-token fuzzy path scorer returning `(score, matched_char_indices)`.
pub fn fuzzy_score_idea(query: &str, candidate: &str) -> Option<(i32, Vec<usize>)> {
    let q_trimmed = query.trim();
    if q_trimmed.is_empty() {
        return Some((0, Vec::new()));
    }
    let tokens: Vec<&str> = q_trimmed.split_whitespace().collect();
    let cand_chars: Vec<char> = candidate.chars().collect();
    let cand_lower: Vec<char> = cand_chars.iter().flat_map(|c| c.to_lowercase()).collect();
    let base_start_byte = candidate.rfind('/').map(|i| i + 1).unwrap_or(0);
    let base_start_char = candidate[..base_start_byte].chars().count();
    let base_lower = candidate[base_start_byte..].to_lowercase();
    let stem_lower = base_lower
        .rsplit_once('.')
        .filter(|(s, _)| !s.is_empty())
        .map(|(s, _)| s)
        .unwrap_or(&base_lower);

    let mut total_score = 0i32;
    let mut all_indices: Vec<usize> = Vec::new();
    let mut used_indices: HashSet<usize> = HashSet::new();

    for tok in &tokens {
        let tok_chars: Vec<char> = tok.chars().collect();
        let tok_lower: Vec<char> = tok.to_lowercase().chars().collect();
        if tok_lower.is_empty() {
            continue;
        }
        let is_all_upper_acronym =
            tok_chars.len() >= 2 && tok_chars.iter().all(|c| c.is_ascii_uppercase());

        // Match greedily prioritizing CamelHumps / word boundaries first, then subsequence.
        let mut qi = 0usize;
        let mut tok_score = 0i32;
        let mut prev_idx: Option<usize> = None;
        let mut tok_indices: Vec<usize> = Vec::with_capacity(tok_lower.len());
        let mut hump_hits = 0i32;

        // First try CamelHumps / boundary exact match for acronyms (e.g. GCRP -> GitCodeReaderPanel)
        if is_all_upper_acronym {
            let mut bi = 0usize;
            let mut b_indices = Vec::with_capacity(tok_lower.len());
            for (ci, &ch) in cand_chars.iter().enumerate() {
                let is_boundary = ci == 0
                    || ci == base_start_char
                    || matches!(cand_chars[ci - 1], '/' | '_' | '-' | '.')
                    || (ch.is_ascii_uppercase() && cand_chars[ci - 1].is_ascii_lowercase());
                if is_boundary && cand_lower.get(ci) == Some(&tok_lower[bi]) {
                    b_indices.push(ci);
                    bi += 1;
                    if bi == tok_lower.len() {
                        break;
                    }
                }
            }
            if bi == tok_lower.len() {
                tok_score += 900 + (bi as i32 * 45);
                if b_indices[0] >= base_start_char {
                    tok_score += 250;
                }
                tok_indices = b_indices;
                qi = tok_lower.len();
            }
        }

        if qi < tok_lower.len() {
            for (ci, &ch_low) in cand_lower.iter().enumerate() {
                if ci >= cand_chars.len() {
                    break;
                }
                if ch_low == tok_lower[qi] {
                    let orig = cand_chars[ci];
                    let prev_ch = if ci > 0 { cand_chars[ci - 1] } else { '/' };
                    let is_path_boundary = ci == 0 || matches!(prev_ch, '/' | '_' | '-' | '.');
                    let is_camel_hump =
                        orig.is_ascii_uppercase() && prev_ch.is_ascii_lowercase();

                    tok_score += 12;
                    if is_path_boundary {
                        tok_score += 22;
                    }
                    if is_camel_hump {
                        tok_score += 28;
                        hump_hits += 1;
                    }
                    if ci >= base_start_char {
                        tok_score += 10;
                    }
                    if prev_idx == Some(ci.saturating_sub(1)) {
                        tok_score += 16;
                    }
                    prev_idx = Some(ci);
                    tok_indices.push(ci);
                    qi += 1;
                    if qi == tok_lower.len() {
                        break;
                    }
                }
            }
        }

        if qi < tok_lower.len() {
            return None;
        }

        let tok_lower_str = tok.to_lowercase();
        let tier = if base_lower == tok_lower_str {
            2400
        } else if stem_lower == tok_lower_str {
            1800
        } else if base_lower.starts_with(&tok_lower_str) {
            1200
        } else if base_lower.contains(&tok_lower_str) {
            650
        } else if hump_hits >= 2 {
            500
        } else {
            0
        };

        total_score += tok_score + tier;
        for idx in tok_indices {
            if used_indices.insert(idx) {
                all_indices.push(idx);
            }
        }
    }

    all_indices.sort_unstable();
    let depth = candidate.bytes().filter(|&b| b == b'/').count() as i32;
    let len_penalty = (cand_chars.len() as i32) / 5;
    Some((total_score - len_penalty - depth * 4, all_indices))
}

fn clip_preview(line: &str) -> String {
    if line.chars().count() > MAX_PREVIEW_CHARS {
        line.chars().take(MAX_PREVIEW_CHARS).collect()
    } else {
        line.to_string()
    }
}

fn normalize_dir_scope(scope: Option<&str>) -> Option<String> {
    scope
        .map(|s| s.trim().replace('\\', "/"))
        .map(|s| s.trim_start_matches("./").trim_matches('/').to_string())
        .filter(|s| !s.is_empty())
}

pub async fn search_project_files_fuzzy(
    raw_root: &str,
    raw_query: &str,
    include_glob: Option<&str>,
    exclude_glob: Option<&str>,
    dir_scope: Option<&str>,
    limit: Option<usize>,
) -> Result<FuzzyFileSearchResponse> {
    let start = Instant::now();
    let (clean_q, parsed_line) = parse_query_with_line(raw_query);
    let cap = limit.unwrap_or(60).clamp(1, 300);
    let dir_prefix = normalize_dir_scope(dir_scope);

    let (root_str, _eff_root, files, raw_trunc) = get_cached_repo_files(raw_root).await?;
    let total_indexed = files.len();

    let inc_owned = include_glob.map(ToString::to_string);
    let exc_owned = exclude_glob.map(ToString::to_string);
    let q_owned = clean_q.clone();

    let (hits, truncated) = tokio::task::spawn_blocking(move || {
        let mut scored: Vec<FuzzyFileItem> = Vec::new();
        for p in &files {
            if let Some(ref prefix) = dir_prefix {
                if !p.starts_with(prefix) || (p.len() > prefix.len() && p.as_bytes()[prefix.len()] != b'/') {
                    continue;
                }
            }
            if !matches_glob_patterns(p, inc_owned.as_deref(), exc_owned.as_deref()) {
                continue;
            }
            if let Some((score, match_indices)) = fuzzy_score_idea(&q_owned, p) {
                scored.push(FuzzyFileItem {
                    path: p.clone(),
                    score,
                    match_indices,
                });
            }
        }
        scored.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.path.cmp(&b.path)));
        let trunc = raw_trunc || scored.len() > cap;
        scored.truncate(cap);
        (scored, trunc)
    })
    .await
    .map_err(|e| GitStudioError::Io(std::io::Error::other(e)))?;

    Ok(FuzzyFileSearchResponse {
        root_path: root_str,
        query: clean_q,
        parsed_line,
        files: hits,
        total_indexed,
        truncated,
        elapsed_ms: start.elapsed().as_millis() as u64,
    })
}

fn read_text_file_bounded(full: &Path) -> Option<Arc<str>> {
    let meta = std::fs::metadata(full).ok()?;
    if !meta.is_file() || meta.len() > MAX_SEARCH_FILE_BYTES {
        return None;
    }
    let mtime_nanos = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let file_len = meta.len();

    // Fast path: warm hit in bounded 48 MiB RAM cache keyed by (path, mtime, len)
    {
        let cache = CONTENT_CACHE.read();
        if let Some(entry) = cache.entries.get(full) {
            if entry.mtime_nanos == mtime_nanos
                && entry.len == file_len
                && entry.last_hit.elapsed() <= CONTENT_CACHE_TTL
            {
                return Some(Arc::clone(&entry.content));
            }
        }
    }

    let file = std::fs::File::open(full).ok()?;
    let mut bytes = Vec::with_capacity((file_len as usize).min(64 * 1024));
    file.take(MAX_SEARCH_FILE_BYTES).read_to_end(&mut bytes).ok()?;
    if memchr::memchr(0, &bytes[..bytes.len().min(4096)]).is_some() {
        return None;
    }
    let content: Arc<str> = Arc::from(String::from_utf8_lossy(&bytes).into_owned());
    let byte_size = content.len();

    if byte_size <= 512 * 1024 {
        let mut cache = CONTENT_CACHE.write();
        if cache.total_bytes.saturating_add(byte_size) > CONTENT_CACHE_MAX_BYTES {
            // Evict expired or oldest half of entries cleanly
            cache.entries.retain(|_, v| v.last_hit.elapsed() <= CONTENT_CACHE_TTL);
            let mut new_total: usize = cache.entries.values().map(|v| v.content.len()).sum();
            if new_total.saturating_add(byte_size) > CONTENT_CACHE_MAX_BYTES {
                let mut by_age: Vec<(PathBuf, Instant)> = cache
                    .entries
                    .iter()
                    .map(|(k, v)| (k.clone(), v.last_hit))
                    .collect();
                by_age.sort_by_key(|(_, ts)| *ts);
                for (k, _) in by_age.into_iter().take(cache.entries.len() / 2 + 1) {
                    if let Some(rem) = cache.entries.remove(&k) {
                        new_total = new_total.saturating_sub(rem.content.len());
                    }
                    if new_total.saturating_add(byte_size) <= CONTENT_CACHE_MAX_BYTES {
                        break;
                    }
                }
            }
            cache.total_bytes = new_total;
        }
        if let Some(prev) = cache.entries.insert(
            full.to_path_buf(),
            CachedFileMeta {
                mtime_nanos,
                len: file_len,
                last_hit: Instant::now(),
                content: Arc::clone(&content),
            },
        ) {
            cache.total_bytes = cache.total_bytes.saturating_sub(prev.content.len());
        }
        cache.total_bytes = cache.total_bytes.saturating_add(byte_size);
    }

    Some(content)
}

pub async fn search_project_code_advanced(req: &AdvancedSearchRequest) -> Result<SearchCodeResponse> {
    let start = Instant::now();
    let q = req.query.trim();
    if q.is_empty() {
        return Err(GitStudioError::InvalidInput("empty search query".into()));
    }
    let cap = req.limit.unwrap_or(200).clamp(1, MAX_SEARCH_MATCHES);
    let ctx_lines = req.context_lines.min(5);
    let dir_prefix = normalize_dir_scope(req.dir_scope.as_deref());

    let compiled_regex = if req.is_regex || req.whole_word {
        let pattern = if req.is_regex {
            if req.whole_word {
                format!(r"\b(?:{q})\b")
            } else {
                q.to_string()
            }
        } else {
            format!(r"\b{}\b", regex::escape(q))
        };
        Some(
            RegexBuilder::new(&pattern)
                .case_insensitive(!req.case_sensitive)
                .size_limit(2 * 1024 * 1024)
                .build()
                .map_err(|e| GitStudioError::InvalidInput(format!("invalid regex: {e}")))?,
        )
    } else {
        None
    };

    let (root_str, eff_root, files, _raw_trunc) = get_cached_repo_files(&req.root).await?;
    let inc_owned = req.include_glob.clone();
    let exc_owned = req.exclude_glob.clone();
    let q_owned = q.to_string();
    let case_sensitive = req.case_sensitive;

    let (matches, total_files_matched, scanned_files, truncated) =
        tokio::task::spawn_blocking(move || {
            let candidates: Vec<String> = files
                .into_iter()
                .filter(|p| {
                    if is_likely_binary_path(p) {
                        return false;
                    }
                    if let Some(ref prefix) = dir_prefix {
                        if !p.starts_with(prefix)
                            || (p.len() > prefix.len() && p.as_bytes()[prefix.len()] != b'/')
                        {
                            return false;
                        }
                    }
                    matches_glob_patterns(p, inc_owned.as_deref(), exc_owned.as_deref())
                })
                .collect();

            let total_candidates = candidates.len();
            if total_candidates == 0 {
                return (Vec::new(), 0usize, 0usize, false);
            }

            let num_threads = std::thread::available_parallelism()
                .map(|n| n.get())
                .unwrap_or(4)
                .clamp(1, 8)
                .min(total_candidates);
            let chunk_size = total_candidates.div_ceil(num_threads);

            let global_hits = AtomicUsize::new(0);
            let hit_truncated = AtomicBool::new(false);
            let needle_lower = q_owned.to_lowercase();
            let needle_bytes = if case_sensitive {
                q_owned.as_bytes()
            } else {
                needle_lower.as_bytes()
            };
            let finder = if compiled_regex.is_none() {
                Some(memmem::Finder::new(needle_bytes))
            } else {
                None
            };

            let mut thread_results: Vec<(Vec<SearchMatchItem>, usize)> =
                Vec::with_capacity(num_threads);

            std::thread::scope(|scope| {
                let mut handles = Vec::with_capacity(num_threads);
                for chunk in candidates.chunks(chunk_size) {
                    let eff_root_ref = &eff_root;
                    let re_ref = &compiled_regex;
                    let finder_ref = &finder;
                    let q_ref = &q_owned;
                    let hits_ref = &global_hits;
                    let trunc_ref = &hit_truncated;

                    handles.push(scope.spawn(move || {
                        let mut local_matches: Vec<SearchMatchItem> = Vec::new();
                        let mut local_files_matched = 0usize;
                        // Round 2 optimization: per-thread reusable scratch buffer (O(1) allocations per file!)
                        let mut lower_scratch: Vec<u8> = Vec::with_capacity(512);

                        for rel in chunk {
                            if hits_ref.load(Ordering::Relaxed) >= cap {
                                trunc_ref.store(true, Ordering::Relaxed);
                                break;
                            }
                            let Some(text) = read_text_file_bounded(&eff_root_ref.join(rel)) else {
                                continue;
                            };

                            // Round 2 optimization: skip full line-by-line scan for literal queries if whole-file needle isn't present!
                            if re_ref.is_none() && case_sensitive {
                                if let Some(f) = finder_ref.as_ref() {
                                    if f.find(text.as_bytes()).is_none() {
                                        continue;
                                    }
                                }
                            }

                            let lines: Vec<&str> = if ctx_lines > 0 {
                                text.lines().collect()
                            } else {
                                Vec::new()
                            };
                            let mut file_had_hit = false;

                            let line_iter: Box<dyn Iterator<Item = (usize, &str)>> =
                                if ctx_lines > 0 {
                                    Box::new(lines.iter().copied().enumerate())
                                } else {
                                    Box::new(text.lines().enumerate())
                                };

                            for (idx, line) in line_iter {
                                let found = if let Some(ref re) = re_ref {
                                    re.find(line).map(|m| (m.start(), m.end() - m.start()))
                                } else if case_sensitive {
                                    finder_ref
                                        .as_ref()
                                        .and_then(|f| f.find(line.as_bytes()))
                                        .map(|pos| (pos, q_ref.len()))
                                } else {
                                    lower_scratch.clear();
                                    lower_scratch.extend(line.bytes().map(|b| b.to_ascii_lowercase()));
                                    finder_ref
                                        .as_ref()
                                        .and_then(|f| f.find(&lower_scratch))
                                        .map(|pos| (pos, q_ref.len()))
                                };

                                if let Some((byte_pos, byte_len)) = found {
                                    let prev_count = hits_ref.fetch_add(1, Ordering::Relaxed);
                                    if prev_count >= cap {
                                        trunc_ref.store(true, Ordering::Relaxed);
                                        break;
                                    }
                                    file_had_hit = true;
                                    let col_chars = line[..byte_pos.min(line.len())].chars().count() as u32 + 1;
                                    let end_byte = (byte_pos + byte_len).min(line.len());
                                    let match_chars = line[byte_pos.min(line.len())..end_byte].chars().count() as u32;

                                    let (before_lines, after_lines) = if ctx_lines > 0 {
                                        let b_start = idx.saturating_sub(ctx_lines);
                                        let a_end = (idx + 1 + ctx_lines).min(lines.len());
                                        (
                                            lines[b_start..idx].iter().map(|s| clip_preview(s)).collect(),
                                            lines[idx + 1..a_end].iter().map(|s| clip_preview(s)).collect(),
                                        )
                                    } else {
                                        (Vec::new(), Vec::new())
                                    };

                                    local_matches.push(SearchMatchItem {
                                        path: rel.clone(),
                                        line: (idx + 1) as u32,
                                        column: col_chars,
                                        match_len: match_chars.max(1),
                                        preview: clip_preview(line),
                                        before_lines,
                                        after_lines,
                                    });
                                }
                            }
                            if file_had_hit {
                                local_files_matched += 1;
                            }
                        }
                        (local_matches, local_files_matched)
                    }));
                }

                for h in handles {
                    if let Ok(res) = h.join() {
                        thread_results.push(res);
                    }
                }
            });

            let mut all_matches = Vec::new();
            let mut total_files = 0usize;
            for (lm, fc) in thread_results {
                all_matches.extend(lm);
                total_files += fc;
            }
            all_matches.sort_by(|a, b| a.path.cmp(&b.path).then_with(|| a.line.cmp(&b.line)));
            let trunc = hit_truncated.load(Ordering::Relaxed) || all_matches.len() > cap;
            all_matches.truncate(cap);
            (all_matches, total_files, total_candidates, trunc)
        })
        .await
        .map_err(|e| GitStudioError::Io(std::io::Error::other(e)))?;

    Ok(SearchCodeResponse {
        root_path: root_str,
        query: q.to_string(),
        matches,
        truncated,
        total_files_matched,
        scanned_files,
        elapsed_ms: start.elapsed().as_millis() as u64,
    })
}

fn extract_symbols_from_text(path: &str, text: &str, out: &mut Vec<RawSymbolEntry>) {
    static SYM_RE: LazyLock<Option<regex::Regex>> = LazyLock::new(|| {
        regex::Regex::new(
            r"^\s*(?:export\s+(?:default\s+)?)?(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?(fn|function|struct|enum|trait|type|interface|class|def|func|const|let)\s+([A-Za-z_][A-Za-z0-9_]*)",
        )
        .ok()
    });
    let Some(re) = SYM_RE.as_ref() else {
        return;
    };
    for (idx, line) in text.lines().enumerate() {
        let trimmed = line.trim();
        if trimmed.is_empty()
            || trimmed.starts_with("//")
            || trimmed.starts_with('#')
            || trimmed.starts_with('*')
            || trimmed.starts_with("/*")
        {
            continue;
        }
        if let Some(caps) = re.captures(line) {
            let kw = caps.get(1).map(|m| m.as_str()).unwrap_or("");
            let name = caps.get(2).map(|m| m.as_str()).unwrap_or("");
            if name.len() < 2 {
                continue;
            }
            // Skip noisy local `let` variables; keep only uppercase/exported declarations.
            if kw == "let" && !trimmed.starts_with("export ") {
                continue;
            }
            let kind = match kw {
                "fn" | "function" | "def" | "func" => "fn",
                "struct" => "struct",
                "enum" => "enum",
                "trait" => "trait",
                "interface" => "interface",
                "class" => "class",
                "type" => "type",
                "const" => "const",
                _ => "symbol",
            };
            out.push(RawSymbolEntry {
                name: name.to_string(),
                kind,
                path: path.to_string(),
                line: (idx + 1) as u32,
                signature: clip_preview(trimmed),
            });
        }
    }
}

pub async fn search_project_symbols(
    raw_root: &str,
    raw_query: &str,
    dir_scope: Option<&str>,
    limit: Option<usize>,
) -> Result<WorkspaceSymbolSearchResponse> {
    let start = Instant::now();
    let q = raw_query.trim().to_string();
    let cap = limit.unwrap_or(80).clamp(1, 300);
    let dir_prefix = normalize_dir_scope(dir_scope);

    let dir = resolve_dir_root(raw_root)?;
    let eff_root = detect_git_root(&dir).await.unwrap_or(dir);
    let root_str = eff_root.to_string_lossy().into_owned();

    let cached_syms = {
        let guard = SYMBOL_CACHE.read();
        guard
            .get(&eff_root)
            .filter(|(ts, _)| ts.elapsed() <= SYMBOL_CACHE_TTL)
            .map(|(_, syms)| syms.clone())
    };

    let all_syms = if let Some(s) = cached_syms {
        s
    } else {
        let (_, eff2, files, _) = get_cached_repo_files(raw_root).await?;
        let built = tokio::task::spawn_blocking(move || {
            let sym_files: Vec<String> = files
                .into_iter()
                .filter(|p| is_symbol_file(p) && !is_likely_binary_path(p))
                .collect();
            if sym_files.is_empty() {
                return Vec::new();
            }
            let num_threads = std::thread::available_parallelism()
                .map(|n| n.get())
                .unwrap_or(4)
                .clamp(1, 8)
                .min(sym_files.len());
            let chunk_size = sym_files.len().div_ceil(num_threads);
            let mut results: Vec<Vec<RawSymbolEntry>> = Vec::with_capacity(num_threads);
            std::thread::scope(|scope| {
                let mut handles = Vec::with_capacity(num_threads);
                for chunk in sym_files.chunks(chunk_size) {
                    let eff_ref = &eff2;
                    handles.push(scope.spawn(move || {
                        let mut local = Vec::new();
                        for rel in chunk {
                            if let Some(text) = read_text_file_bounded(&eff_ref.join(rel)) {
                                extract_symbols_from_text(rel, &text, &mut local);
                            }
                        }
                        local
                    }));
                }
                for h in handles {
                    if let Ok(v) = h.join() {
                        results.push(v);
                    }
                }
            });
            let mut merged = Vec::new();
            for v in results {
                merged.extend(v);
            }
            merged
        })
        .await
        .map_err(|e| GitStudioError::Io(std::io::Error::other(e)))?;

        let mut guard = SYMBOL_CACHE.write();
        if guard.len() > 8 {
            guard.retain(|_, (ts, _)| ts.elapsed() <= SYMBOL_CACHE_TTL);
        }
        guard.insert(eff_root, (Instant::now(), built.clone()));
        built
    };

    let total_symbols = all_syms.len();
    let (hits, truncated) = tokio::task::spawn_blocking(move || {
        let mut matched: Vec<WorkspaceSymbolItem> = Vec::new();
        for sym in all_syms {
            if let Some(ref prefix) = dir_prefix {
                if !sym.path.starts_with(prefix)
                    || (sym.path.len() > prefix.len() && sym.path.as_bytes()[prefix.len()] != b'/')
                {
                    continue;
                }
            }
            if q.is_empty() {
                matched.push(WorkspaceSymbolItem {
                    name: sym.name,
                    kind: sym.kind.to_string(),
                    path: sym.path,
                    line: sym.line,
                    signature: sym.signature,
                    score: 0,
                    match_indices: Vec::new(),
                });
                if matched.len() >= cap {
                    return (matched, true);
                }
            } else if let Some((score, match_indices)) = fuzzy_score_idea(&q, &sym.name) {
                matched.push(WorkspaceSymbolItem {
                    name: sym.name,
                    kind: sym.kind.to_string(),
                    path: sym.path,
                    line: sym.line,
                    signature: sym.signature,
                    score,
                    match_indices,
                });
            }
        }
        matched.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.name.cmp(&b.name)));
        let trunc = matched.len() > cap;
        matched.truncate(cap);
        (matched, trunc)
    })
    .await
    .map_err(|e| GitStudioError::Io(std::io::Error::other(e)))?;

    Ok(WorkspaceSymbolSearchResponse {
        root_path: root_str,
        query: raw_query.trim().to_string(),
        symbols: hits,
        total_symbols,
        truncated,
        elapsed_ms: start.elapsed().as_millis() as u64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_query_with_optional_line_and_column() {
        assert_eq!(parse_query_with_line("GitCodeReader.tsx:42"), ("GitCodeReader.tsx".into(), Some(42)));
        assert_eq!(parse_query_with_line("src/main.rs:10:5"), ("src/main.rs".into(), Some(10)));
        assert_eq!(parse_query_with_line("App.tsx"), ("App.tsx".into(), None));
        assert_eq!(parse_query_with_line("C:\\work\\a.rs"), ("C:\\work\\a.rs".into(), None));
    }

    #[test]
    fn matches_idea_camel_humps_and_multi_tokens() {
        let (s_exact, idx_exact) = fuzzy_score_idea("GCRP", "apps/web/src/GitCodeReaderPanel.tsx").unwrap();
        let (s_other, _) = fuzzy_score_idea("GCRP", "apps/web/src/git/code/reader_page.ts").unwrap();
        assert!(s_exact > s_other, "CamelHumps exact match should outrank scattered match");
        assert!(!idx_exact.is_empty());

        assert!(fuzzy_score_idea("git reader", "apps/web/src/features/git-studio/GitCodeReaderPanel.tsx").is_some());
        assert!(fuzzy_score_idea("xyzzy", "apps/web/src/features/git-studio/GitCodeReaderPanel.tsx").is_none());
    }

    #[test]
    fn matches_glob_include_and_exclude_masks() {
        assert!(matches_glob_patterns("src/App.tsx", Some("*.ts, *.tsx"), None));
        assert!(!matches_glob_patterns("src/App.test.tsx", Some("*.tsx, !*.test.*"), None));
        assert!(!matches_glob_patterns("src/main.rs", Some("*.ts, *.tsx"), None));
        assert!(matches_glob_patterns("rust/crates/a/src/lib.rs", Some("*.rs"), Some("*test*")));
    }

    #[test]
    fn extracts_symbols_across_rust_and_typescript() {
        let mut syms = Vec::new();
        extract_symbols_from_text(
            "src/search.rs",
            "pub async fn search_project_code_advanced() {}\npub struct FuzzyFileItem {}\n// fn ignored() {}",
            &mut syms,
        );
        extract_symbols_from_text(
            "src/App.tsx",
            "export interface SearchOptions {}\nexport function CodeGlobalSearchModal() {}\nlet localOnly = 1;",
            &mut syms,
        );
        let names: Vec<&str> = syms.iter().map(|s| s.name.as_str()).collect();
        assert!(names.contains(&"search_project_code_advanced"));
        assert!(names.contains(&"FuzzyFileItem"));
        assert!(names.contains(&"SearchOptions"));
        assert!(names.contains(&"CodeGlobalSearchModal"));
        assert!(!names.contains(&"ignored"));
        assert!(!names.contains(&"localOnly"));
    }

    #[tokio::test]
    async fn stress_bench_1500_files_fuzzy_text_cache_and_symbols() {
        let dir = std::env::temp_dir().join(format!(
            "mateone-search-bench-{}",
            std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        for i in 0..1500 {
            let sub = dir.join(format!("mod_{}", i % 30));
            std::fs::create_dir_all(&sub).unwrap();
            let (name, body) = if i == 777 {
                (
                    "GitCodeReaderPanel.tsx",
                    "export function GitCodeReaderPanel() {\n  const needle = 'SPECIAL_IDEA_TOKEN';\n  return needle;\n}\n",
                )
            } else if i % 2 == 0 {
                (
                    "service.rs",
                    "pub async fn handle_request() {\n    let status = \"ok\";\n    // sample worker implementation\n}\n",
                )
            } else {
                (
                    "helper.ts",
                    "export function formatLabel(v: string) {\n  return v.trim();\n}\n",
                )
            };
            let target = if i == 777 {
                sub.join(name)
            } else {
                sub.join(format!("{i}_{name}"))
            };
            std::fs::write(&target, body).unwrap();
        }
        let root_str = dir.to_string_lossy().into_owned();

        // 1. Fuzzy CamelHumps file search
        let t_fuzzy = Instant::now();
        let f_res = search_project_files_fuzzy(&root_str, "GCRP", Some("*.tsx"), None, None, Some(10))
            .await
            .unwrap();
        let dt_fuzzy = t_fuzzy.elapsed();
        assert!(!f_res.files.is_empty());
        assert!(f_res.files[0].path.ends_with("GitCodeReaderPanel.tsx"));

        // 2. Cold full-text parallel search with context lines
        let t_cold = Instant::now();
        let cold = search_project_code_advanced(&AdvancedSearchRequest {
            root: root_str.clone(),
            query: "SPECIAL_IDEA_TOKEN".into(),
            case_sensitive: false,
            whole_word: true,
            is_regex: false,
            include_glob: Some("*.tsx, *.rs".into()),
            exclude_glob: None,
            dir_scope: None,
            context_lines: 1,
            limit: Some(50),
        })
        .await
        .unwrap();
        let dt_cold = t_cold.elapsed();
        assert_eq!(cold.matches.len(), 1);
        assert_eq!(cold.matches[0].line, 2);
        assert_eq!(cold.matches[0].match_len, "SPECIAL_IDEA_TOKEN".len() as u32);
        assert!(!cold.matches[0].before_lines.is_empty());
        assert!(!cold.matches[0].after_lines.is_empty());

        // 3. Warm RAM-cached full-text search
        let t_warm = Instant::now();
        let warm = search_project_code_advanced(&AdvancedSearchRequest {
            root: root_str.clone(),
            query: "SPECIAL_IDEA_TOKEN".into(),
            case_sensitive: true,
            whole_word: false,
            is_regex: false,
            include_glob: None,
            exclude_glob: None,
            dir_scope: None,
            context_lines: 1,
            limit: Some(50),
        })
        .await
        .unwrap();
        let dt_warm = t_warm.elapsed();
        assert_eq!(warm.matches.len(), 1);

        // 4. Parallel workspace symbols
        let t_sym = Instant::now();
        let sym_res = search_project_symbols(&root_str, "GCRP", None, Some(20))
            .await
            .unwrap();
        let dt_sym = t_sym.elapsed();
        assert!(sym_res.symbols.iter().any(|s| s.name == "GitCodeReaderPanel"));

        eprintln!(
            "[round2-bench 1500 files] fuzzy={dt_fuzzy:?} cold_text={dt_cold:?} warm_text={dt_warm:?} symbols={dt_sym:?}"
        );
        invalidate_search_caches(&dir);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
