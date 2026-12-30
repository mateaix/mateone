use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};

use super::helpers::{normalize_entity_type, normalize_scope, normalize_status};
use super::types::MemoryEntryRecord;

#[derive(Debug, Clone)]
pub struct ParsedVaultNote {
    pub id: Option<String>,
    pub title: String,
    pub content: String,
    pub summary: Option<String>,
    pub scope: String,
    pub scope_id: Option<String>,
    pub entity_type: String,
    pub entity_ref: String,
    pub status: String,
    pub confidence: Option<f64>,
    pub verified_count: Option<i64>,
    pub half_life_days: Option<f64>,
    pub pinned: Option<bool>,
    pub tags: Vec<String>,
    pub wikilinks: Vec<String>,
}

pub fn resolve_vault_dir(db_path: &Path) -> PathBuf {
    db_path
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("vault")
}

pub fn ensure_vault_layout(vault_dir: &Path) -> Result<(), String> {
    for rel in [
        "entities/ssh",
        "entities/db",
        "entities/repos",
        "entities/apis",
        "playbooks",
        "incidents",
        "episodes",
        "inbox",
        "notes",
    ] {
        fs::create_dir_all(vault_dir.join(rel))
            .map_err(|e| format!("create vault dir {rel}: {e}"))?;
    }
    Ok(())
}

/// Pure-Rust DLP scrubber ensuring zero plaintext credentials ever land in the Markdown Vault.
pub fn redact_vault_secrets(input: &str) -> (String, usize) {
    let mut redactions = 0usize;
    let mut out = String::with_capacity(input.len());

    // 1. Strip PEM private key blocks line by line
    let mut in_pem = false;
    let mut lines_after_pem = Vec::new();
    for line in input.lines() {
        let trimmed = line.trim();
        if trimmed.contains("-----BEGIN ") && trimmed.contains("PRIVATE KEY-----") {
            in_pem = true;
            redactions += 1;
            lines_after_pem.push("[REDACTED_PRIVATE_KEY]".to_string());
            continue;
        }
        if in_pem {
            if trimmed.contains("-----END ") && trimmed.contains("PRIVATE KEY-----") {
                in_pem = false;
            }
            continue;
        }
        lines_after_pem.push(line.to_string());
    }
    let stage1 = lines_after_pem.join("\n");

    // 2. Redact connection URL passwords (scheme://user:password@host)
    let (stage2, n_urls) = redact_url_passwords(&stage1);
    redactions += n_urls;

    // 3. Redact Bearer tokens and sensitive key=value assignments line by line
    for (idx, line) in stage2.lines().enumerate() {
        if idx > 0 {
            out.push('\n');
        }
        let (clean_line, n_line) = redact_line_secrets(line);
        redactions += n_line;
        out.push_str(&clean_line);
    }
    if input.ends_with('\n') {
        out.push('\n');
    }

    (out, redactions)
}

fn redact_url_passwords(input: &str) -> (String, usize) {
    let schemes = [
        "postgresql://",
        "postgres://",
        "mysql://",
        "mongodb+srv://",
        "mongodb://",
        "rediss://",
        "redis://",
        "mssql://",
        "sqlserver://",
    ];
    let mut s = input.to_string();
    let mut count = 0usize;
    for scheme in schemes {
        let mut cursor = 0usize;
        while let Some(rel_start) = s[cursor..].find(scheme) {
            let start = cursor + rel_start + scheme.len();
            let rest = &s[start..];
            let end_offset = rest
                .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | ')' | ']' | ',' | ';'))
                .unwrap_or(rest.len());
            let authority = &rest[..end_offset];
            if let Some(at_pos) = authority.rfind('@') {
                let userinfo = &authority[..at_pos];
                if let Some(colon_pos) = userinfo.find(':') {
                    let pass_start = start + colon_pos + 1;
                    let pass_end = start + at_pos;
                    if pass_end > pass_start && &s[pass_start..pass_end] != "[REDACTED_PASSWORD]" {
                        s.replace_range(pass_start..pass_end, "[REDACTED_PASSWORD]");
                        count += 1;
                        cursor = pass_start + "[REDACTED_PASSWORD]".len();
                        continue;
                    }
                }
            }
            cursor = start;
            if cursor >= s.len() {
                break;
            }
        }
    }
    (s, count)
}

fn redact_line_secrets(line: &str) -> (String, usize) {
    let mut out = line.to_string();
    let mut count = 0usize;

    // Authorization: Bearer <token>
    let lower = out.to_ascii_lowercase();
    if let Some(pos) = lower.find("bearer ") {
        let start = pos + "bearer ".len();
        let rest = &out[start..];
        let tok_len = rest
            .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | ',' | ';'))
            .unwrap_or(rest.len());
        if tok_len >= 8 && !rest[..tok_len].starts_with("[REDACTED") {
            out.replace_range(start..start + tok_len, "[REDACTED_TOKEN]");
            count += 1;
        }
    }

    // High-risk API token prefixes
    for prefix in ["sk-", "ghp_", "gho_", "glpat-", "xoxb-", "xoxp-", "AIza", "AKIA"] {
        let mut cursor = 0usize;
        while let Some(rel) = out[cursor..].find(prefix) {
            let start = cursor + rel;
            let prev_ok = start == 0
                || !out[..start]
                    .chars()
                    .last()
                    .map(|c| c.is_alphanumeric() || c == '_')
                    .unwrap_or(false);
            if !prev_ok {
                cursor = start + prefix.len();
                continue;
            }
            let rest = &out[start..];
            let tok_len = rest
                .find(|c: char| !(c.is_alphanumeric() || matches!(c, '-' | '_')))
                .unwrap_or(rest.len());
            if tok_len >= 16 {
                out.replace_range(start..start + tok_len, "[REDACTED_TOKEN]");
                count += 1;
                cursor = start + "[REDACTED_TOKEN]".len();
            } else {
                cursor = start + prefix.len();
            }
        }
    }

    // password= / api_key= / secret= / access_token=
    for key in [
        "password",
        "passwd",
        "api_key",
        "apikey",
        "access_token",
        "refresh_token",
        "private_key",
        "client_secret",
        "secret",
    ] {
        let low = out.to_ascii_lowercase();
        let mut search_from = 0usize;
        while let Some(rel) = low[search_from..].find(key) {
            let k_start = search_from + rel;
            let k_end = k_start + key.len();
            let prev_ok = k_start == 0
                || !low[..k_start]
                    .chars()
                    .last()
                    .map(|c| c.is_alphanumeric() || c == '_')
                    .unwrap_or(false);
            if !prev_ok {
                search_from = k_end;
                continue;
            }
            let after_key = &out[k_end..];
            let sep_trimmed = after_key.trim_start();
            let ws_len = after_key.len() - sep_trimmed.len();
            if sep_trimmed.starts_with('=') || sep_trimmed.starts_with(':') {
                let sep_len = 1;
                let after_sep = &out[k_end + ws_len + sep_len..];
                let val_trimmed = after_sep.trim_start();
                let val_ws = after_sep.len() - val_trimmed.len();
                let val_start = k_end + ws_len + sep_len + val_ws;
                let val_end = if val_trimmed.starts_with('"') || val_trimmed.starts_with('\'') {
                    let q = val_trimmed.chars().next().unwrap();
                    val_trimmed[1..]
                        .find(q)
                        .map(|i| val_start + 1 + i + 1)
                        .unwrap_or(out.len())
                } else {
                    val_trimmed
                        .find(|c: char| c.is_whitespace() || matches!(c, ',' | ';' | ')'))
                        .map(|i| val_start + i)
                        .unwrap_or(out.len())
                };
                let existing_val = &out[val_start..val_end].trim_matches(['"', '\'']);
                if !existing_val.is_empty()
                    && existing_val.len() >= 4
                    && !existing_val.starts_with("[REDACTED")
                {
                    out.replace_range(val_start..val_end, "[REDACTED_SECRET]");
                    count += 1;
                    break;
                }
            }
            search_from = k_end;
        }
    }

    (out, count)
}

pub fn slugify_filename(raw: &str, fallback: &str) -> String {
    let mut slug = String::new();
    let mut last_dash = false;
    for ch in raw.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch.to_ascii_lowercase());
            last_dash = false;
        } else if ch.is_alphanumeric() {
            // Keep Unicode letters/digits (e.g. Chinese) for Obsidian readability
            slug.push(ch);
            last_dash = false;
        } else if !last_dash && !slug.is_empty() {
            slug.push('-');
            last_dash = true;
        }
        if slug.chars().count() >= 48 {
            break;
        }
    }
    let cleaned = slug.trim_matches('-').to_string();
    if cleaned.is_empty() {
        fallback.to_string()
    } else {
        cleaned
    }
}

pub fn default_vault_rel_path(
    entity_type: &str,
    entity_ref: &str,
    title: &str,
    id: &str,
    status: &str,
) -> String {
    let seed = if !entity_ref.trim().is_empty() {
        entity_ref
    } else if !title.trim().is_empty() {
        title
    } else {
        id
    };
    let short_id: String = id.chars().rev().take(6).collect::<Vec<_>>().into_iter().rev().collect();
    let base = slugify_filename(seed, "note");
    let filename = if !entity_ref.trim().is_empty() && status != "pending_review" {
        format!("{base}.md")
    } else {
        format!("{base}-{short_id}.md")
    };
    if status == "pending_review" {
        return format!("inbox/{filename}");
    }
    let folder = match entity_type {
        "ssh_host" => "entities/ssh",
        "database" => "entities/db",
        "repo_module" => "entities/repos",
        "api_service" => "entities/apis",
        "runbook" => "playbooks",
        "incident" => "incidents",
        "episode" => "episodes",
        _ => "notes",
    };
    format!("{folder}/{filename}")
}

pub fn render_vault_markdown(entry: &MemoryEntryRecord) -> String {
    let mut lines = Vec::new();
    lines.push("---".to_string());
    lines.push(format!("id: {}", entry.id));
    lines.push(format!("title: {}", yaml_quote(&entry.title)));
    lines.push(format!("entity_type: {}", entry.entity_type));
    if !entry.entity_ref.is_empty() {
        lines.push(format!("entity_ref: {}", yaml_quote(&entry.entity_ref)));
    }
    lines.push(format!("scope: {}", entry.scope));
    if let Some(sid) = entry.scope_id.as_deref().filter(|s| !s.is_empty()) {
        lines.push(format!("scope_id: {}", yaml_quote(sid)));
    }
    lines.push(format!("status: {}", entry.status));
    lines.push(format!("confidence: {:.2}", entry.confidence));
    lines.push(format!("verified_count: {}", entry.verified_count));
    lines.push(format!("half_life_days: {:.0}", entry.half_life_days));
    lines.push(format!("pinned: {}", entry.pinned));
    if let Some(sup) = entry.supersedes_id.as_deref().filter(|s| !s.is_empty()) {
        lines.push(format!("supersedes_id: {}", yaml_quote(sup)));
    }
    if !entry.tags.is_empty() {
        lines.push(format!("tags: [{}]", entry.tags.join(", ")));
    }
    lines.push("---".to_string());
    lines.push(String::new());
    lines.push(format!("# {}", entry.title));
    lines.push(String::new());
    if !entry.summary.trim().is_empty() {
        lines.push(format!("> {}", entry.summary.trim()));
        lines.push(String::new());
    }
    lines.push(entry.content.trim().to_string());
    lines.push(String::new());
    lines.join("\n")
}

fn yaml_quote(s: &str) -> String {
    let escaped = s.replace('\\', "\\\\").replace('"', "\\\"");
    format!("\"{escaped}\"")
}

fn yaml_unquote(s: &str) -> String {
    let t = s.trim();
    if t.len() >= 2 && ((t.starts_with('"') && t.ends_with('"')) || (t.starts_with('\'') && t.ends_with('\''))) {
        t[1..t.len() - 1].replace("\\\"", "\"").replace("\\\\", "\\")
    } else {
        t.to_string()
    }
}

/// Extract Obsidian `[[target]]` or `[[target|alias]]` wikilinks, skipping fenced code blocks.
pub fn extract_wikilinks(content: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let mut in_fence = false;
    for line in content.lines() {
        if line.trim_start().starts_with("```") {
            in_fence = !in_fence;
            continue;
        }
        if in_fence {
            continue;
        }
        let mut cursor = 0usize;
        while let Some(rel_start) = line[cursor..].find("[[") {
            let start = cursor + rel_start + 2;
            let Some(rel_end) = line[start..].find("]]") else {
                break;
            };
            let raw = &line[start..start + rel_end];
            let target = raw
                .split('|')
                .next()
                .unwrap_or("")
                .split('#')
                .next()
                .unwrap_or("")
                .trim();
            if !target.is_empty() {
                let key = target.to_lowercase();
                if seen.insert(key) {
                    out.push(target.to_string());
                }
            }
            cursor = start + rel_end + 2;
        }
    }
    out
}

pub fn infer_entity_type_from_path(rel_path: &str) -> &'static str {
    let p = rel_path.replace('\\', "/");
    if p.starts_with("entities/ssh/") {
        "ssh_host"
    } else if p.starts_with("entities/db/") {
        "database"
    } else if p.starts_with("entities/repos/") {
        "repo_module"
    } else if p.starts_with("entities/apis/") {
        "api_service"
    } else if p.starts_with("playbooks/") {
        "runbook"
    } else if p.starts_with("incidents/") {
        "incident"
    } else if p.starts_with("episodes/") {
        "episode"
    } else {
        "note"
    }
}

pub fn parse_vault_markdown(rel_path: &str, raw: &str) -> Option<ParsedVaultNote> {
    let trimmed_start = raw.trim_start_matches('\u{feff}');
    let mut id: Option<String> = None;
    let mut title_fm: Option<String> = None;
    let mut scope = "project".to_string();
    let mut scope_id: Option<String> = None;
    let mut entity_type = infer_entity_type_from_path(rel_path).to_string();
    let mut entity_ref = String::new();
    let mut status = if rel_path.starts_with("inbox/") {
        "pending_review".to_string()
    } else {
        "active".to_string()
    };
    let mut confidence: Option<f64> = None;
    let mut verified_count: Option<i64> = None;
    let mut half_life_days: Option<f64> = None;
    let mut pinned: Option<bool> = None;
    let mut tags: Vec<String> = Vec::new();

    let body_raw = if let Some(after_open) = trimmed_start.strip_prefix("---\n") {
        if let Some(end_idx) = after_open.find("\n---") {
            let fm = &after_open[..end_idx];
            for line in fm.lines() {
                let Some((k, v)) = line.split_once(':') else {
                    continue;
                };
                let key = k.trim();
                let val = v.trim();
                match key {
                    "id" if !val.is_empty() => id = Some(yaml_unquote(val)),
                    "title" if !val.is_empty() => title_fm = Some(yaml_unquote(val)),
                    "scope" => scope = normalize_scope(Some(&yaml_unquote(val))),
                    "scope_id" | "scopeId" if !val.is_empty() => {
                        scope_id = Some(yaml_unquote(val));
                    }
                    "entity_type" | "entityType" => {
                        entity_type = normalize_entity_type(Some(&yaml_unquote(val)));
                    }
                    "entity_ref" | "entityRef" => entity_ref = yaml_unquote(val),
                    "status" => status = normalize_status(Some(&yaml_unquote(val))),
                    "confidence" => confidence = val.parse::<f64>().ok(),
                    "verified_count" | "verifiedCount" => verified_count = val.parse::<i64>().ok(),
                    "half_life_days" | "halfLifeDays" => half_life_days = val.parse::<f64>().ok(),
                    "pinned" => pinned = Some(val.eq_ignore_ascii_case("true")),
                    "tags" => {
                        let inner = val.trim_matches(['[', ']']);
                        tags = inner
                            .split(',')
                            .map(|t| yaml_unquote(t).trim().to_string())
                            .filter(|t| !t.is_empty())
                            .collect();
                    }
                    _ => {}
                }
            }
            let after_close = &after_open[end_idx + 4..];
            after_close.strip_prefix('\n').unwrap_or(after_close)
        } else {
            trimmed_start
        }
    } else {
        trimmed_start
    };

    // Strip leading `# Title` and optional `> Summary` blockquote generated by render_vault_markdown
    let mut lines: Vec<&str> = body_raw.lines().collect();
    let mut start_idx = 0usize;
    while start_idx < lines.len() && lines[start_idx].trim().is_empty() {
        start_idx += 1;
    }
    let mut h1_title: Option<String> = None;
    if start_idx < lines.len() {
        if let Some(h) = lines[start_idx].trim().strip_prefix("# ") {
            h1_title = Some(h.trim().to_string());
            start_idx += 1;
        }
    }
    while start_idx < lines.len() && lines[start_idx].trim().is_empty() {
        start_idx += 1;
    }
    let mut summary: Option<String> = None;
    if start_idx < lines.len() {
        if let Some(q) = lines[start_idx].trim().strip_prefix("> ") {
            summary = Some(q.trim().to_string());
            start_idx += 1;
        }
    }
    let content = lines.drain(start_idx..).collect::<Vec<_>>().join("\n").trim().to_string();
    let file_stem = Path::new(rel_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("note")
        .to_string();
    let title = title_fm.or(h1_title).unwrap_or(file_stem);
    if content.is_empty() && summary.is_none() {
        return None;
    }
    let final_content = if content.is_empty() {
        summary.clone().unwrap_or_default()
    } else {
        content
    };
    let wikilinks = extract_wikilinks(&final_content);
    Some(ParsedVaultNote {
        id,
        title,
        content: final_content,
        summary,
        scope,
        scope_id,
        entity_type,
        entity_ref,
        status,
        confidence,
        verified_count,
        half_life_days,
        pinned,
        tags,
        wikilinks,
    })
}

fn is_safe_rel_path(rel_path: &str) -> bool {
    let p = Path::new(rel_path);
    !p.is_absolute()
        && p.components()
            .all(|c| matches!(c, Component::Normal(_) | Component::CurDir))
}

pub fn write_entry_to_vault(
    vault_dir: &Path,
    entry: &MemoryEntryRecord,
) -> Result<(String, usize), String> {
    ensure_vault_layout(vault_dir)?;
    let rel_path = if !entry.vault_path.trim().is_empty() && is_safe_rel_path(&entry.vault_path) {
        entry.vault_path.trim().to_string()
    } else {
        default_vault_rel_path(
            &entry.entity_type,
            &entry.entity_ref,
            &entry.title,
            &entry.id,
            &entry.status,
        )
    };
    let mut safe_entry = entry.clone();
    let (clean_content, n1) = redact_vault_secrets(&safe_entry.content);
    let (clean_summary, n2) = redact_vault_secrets(&safe_entry.summary);
    safe_entry.content = clean_content;
    safe_entry.summary = clean_summary;
    safe_entry.vault_path = rel_path.clone();

    let md = render_vault_markdown(&safe_entry);
    let target = vault_dir.join(&rel_path);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create note parent dir: {e}"))?;
    }
    let tmp = target.with_extension("md.tmp");
    fs::write(&tmp, md.as_bytes()).map_err(|e| format!("write vault tmp file: {e}"))?;
    fs::rename(&tmp, &target).map_err(|e| format!("rename vault file: {e}"))?;
    Ok((rel_path, n1 + n2))
}

pub fn delete_entry_from_vault(vault_dir: &Path, rel_path: &str) {
    let trimmed = rel_path.trim();
    if trimmed.is_empty() || !is_safe_rel_path(trimmed) {
        return;
    }
    let full = vault_dir.join(trimmed);
    if full.is_file() {
        let _ = fs::remove_file(full);
    }
}

pub fn walk_vault_markdown_files(vault_dir: &Path) -> Vec<(String, PathBuf)> {
    let mut out = Vec::new();
    walk_rec(vault_dir, vault_dir, &mut out);
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

fn walk_rec(root: &Path, dir: &Path, out: &mut Vec<(String, PathBuf)>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for ent in entries.flatten() {
        let path = ent.path();
        let name = ent.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        if path.is_dir() {
            walk_rec(root, &path, out);
        } else if path.extension().and_then(|s| s.to_str()) == Some("md") {
            if let Ok(rel) = path.strip_prefix(root) {
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                out.push((rel_str, path));
            }
        }
    }
}
