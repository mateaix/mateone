use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::local_store::{LocalMcpServerPublic, UpsertLocalMcpServerReq};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredLocalMcpPublic {
    pub source: String,
    pub source_label: String,
    pub source_path: String,
    pub name: String,
    pub transport: String,
    pub endpoint_or_command: String,
    pub has_env_secret: bool,
    pub env_keys: Vec<String>,
    pub already_imported: bool,
}

#[derive(Debug, Clone)]
pub struct DiscoveredLocalMcpFull {
    pub public: DiscoveredLocalMcpPublic,
    pub raw_endpoint_or_command: String,
    pub env_json: Option<String>,
}

impl DiscoveredLocalMcpFull {
    pub fn into_upsert_req(self) -> UpsertLocalMcpServerReq {
        UpsertLocalMcpServerReq {
            id: None,
            name: self.public.name,
            transport: Some(self.public.transport),
            endpoint_or_command: self.raw_endpoint_or_command,
            env_json: self.env_json,
            clear_env_secret: None,
            enabled: Some(true),
        }
    }
}

fn tokenize_preserving_quotes(raw: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut cur = String::new();
    let mut quote: Option<char> = None;
    let mut escaped = false;
    for ch in raw.chars() {
        if escaped {
            cur.push(ch);
            escaped = false;
            continue;
        }
        if let Some(q) = quote {
            cur.push(ch);
            if ch == '\\' && q == '"' {
                escaped = true;
            } else if ch == q {
                quote = None;
            }
            continue;
        }
        match ch {
            '\\' => {
                cur.push(ch);
                escaped = true;
            }
            '"' | '\'' => {
                cur.push(ch);
                quote = Some(ch);
            }
            c if c.is_whitespace() => {
                if !cur.is_empty() {
                    tokens.push(std::mem::take(&mut cur));
                }
            }
            c => cur.push(c),
        }
    }
    if !cur.is_empty() {
        tokens.push(cur);
    }
    tokens
}

fn redact_url_userinfo(tok: &str) -> String {
    let (prefix, core, suffix) = if tok.len() >= 2
        && ((tok.starts_with('"') && tok.ends_with('"'))
            || (tok.starts_with('\'') && tok.ends_with('\'')))
    {
        (&tok[..1], &tok[1..tok.len() - 1], &tok[tok.len() - 1..])
    } else {
        ("", tok, "")
    };
    let Some(scheme_pos) = core.find("://") else {
        return tok.to_string();
    };
    let after_scheme = scheme_pos + 3;
    let rest = &core[after_scheme..];
    let end_auth = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let auth = &rest[..end_auth];
    let Some(at_rel) = auth.rfind('@') else {
        return tok.to_string();
    };
    let userinfo = &auth[..at_rel];
    let Some(colon_rel) = userinfo.find(':') else {
        return tok.to_string();
    };
    let user = &userinfo[..colon_rel];
    let host_and_tail = &core[after_scheme + at_rel..];
    format!("{prefix}{}{user}:***{host_and_tail}{suffix}", &core[..after_scheme])
}

fn redact_env_kv(val: &str) -> Option<String> {
    let (prefix, core, suffix) = if val.len() >= 2
        && ((val.starts_with('"') && val.ends_with('"'))
            || (val.starts_with('\'') && val.ends_with('\'')))
    {
        (&val[..1], &val[1..val.len() - 1], &val[val.len() - 1..])
    } else {
        ("", val, "")
    };
    let (k, _v) = core.split_once('=')?;
    if k.is_empty() {
        return None;
    }
    Some(format!("{prefix}{k}=***{suffix}"))
}

pub fn redact_endpoint_secrets(raw: &str) -> String {
    let mut out = Vec::new();
    let tokens = tokenize_preserving_quotes(raw);
    let mut i = 0;
    while i < tokens.len() {
        let tok = &tokens[i];
        let lower = tok.to_ascii_lowercase();
        let is_secret_flag = lower.starts_with("--")
            && (lower.contains("api-key")
                || lower.contains("apikey")
                || lower.contains("token")
                || lower.contains("secret")
                || lower.contains("password")
                || lower.contains("auth"));
        if is_secret_flag {
            if let Some((flag, _val)) = tok.split_once('=') {
                out.push(format!("{flag}=***"));
                i += 1;
                continue;
            }
            out.push(tok.clone());
            if i + 1 < tokens.len() && !tokens[i + 1].starts_with('-') {
                out.push("***".to_string());
                i += 2;
                continue;
            }
            i += 1;
            continue;
        }
        if let Some(rest) = tok.strip_prefix("--env=") {
            if let Some(masked) = redact_env_kv(rest) {
                out.push(format!("--env={masked}"));
                i += 1;
                continue;
            }
        }
        if tok == "-e" || tok == "--env" {
            out.push(tok.clone());
            if i + 1 < tokens.len() {
                if let Some(masked) = redact_env_kv(&tokens[i + 1]) {
                    out.push(masked);
                    i += 2;
                    continue;
                }
            }
            i += 1;
            continue;
        }
        out.push(redact_url_userinfo(tok));
        i += 1;
    }
    out.join(" ")
}

#[derive(Debug, Clone)]
struct CandidateFile {
    source: &'static str,
    source_label: &'static str,
    path: PathBuf,
    is_toml: bool,
}

fn candidate_config_files() -> Vec<CandidateFile> {
    let mut out = Vec::new();
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .ok()
        .map(PathBuf::from);
    if let Some(h) = home {
        out.push(CandidateFile {
            source: "claude-desktop",
            source_label: "Claude Desktop",
            path: h.join("Library/Application Support/Claude/claude_desktop_config.json"),
            is_toml: false,
        });
        out.push(CandidateFile {
            source: "claude-desktop",
            source_label: "Claude Desktop",
            path: h.join(".config/Claude/claude_desktop_config.json"),
            is_toml: false,
        });
        out.push(CandidateFile {
            source: "cursor",
            source_label: "Cursor",
            path: h.join(".cursor/mcp.json"),
            is_toml: false,
        });
        out.push(CandidateFile {
            source: "claude-code",
            source_label: "Claude Code",
            path: h.join(".claude.json"),
            is_toml: false,
        });
        out.push(CandidateFile {
            source: "claude-code",
            source_label: "Claude Code",
            path: h.join(".claude/settings.json"),
            is_toml: false,
        });
        out.push(CandidateFile {
            source: "codex",
            source_label: "Codex CLI",
            path: h.join(".codex/config.toml"),
            is_toml: true,
        });
        out.push(CandidateFile {
            source: "windsurf",
            source_label: "Windsurf",
            path: h.join(".codeium/windsurf/mcp_config.json"),
            is_toml: false,
        });
    }
    if let Ok(appdata) = std::env::var("APPDATA") {
        let trimmed = appdata.trim();
        if !trimmed.is_empty() {
            out.push(CandidateFile {
                source: "claude-desktop",
                source_label: "Claude Desktop",
                path: PathBuf::from(trimmed).join("Claude/claude_desktop_config.json"),
                is_toml: false,
            });
        }
    }
    out
}

pub fn discover_local_mcps_public(
    existing: &[LocalMcpServerPublic],
) -> Vec<DiscoveredLocalMcpPublic> {
    discover_local_mcps_full(existing)
        .into_iter()
        .map(|d| d.public)
        .collect()
}

pub fn discover_local_mcps_full(
    existing: &[LocalMcpServerPublic],
) -> Vec<DiscoveredLocalMcpFull> {
    let mut results = Vec::new();
    let mut seen: HashSet<(String, String)> = HashSet::new();

    for cand in candidate_config_files() {
        let Ok(raw) = std::fs::read_to_string(&cand.path) else {
            continue;
        };
        let path_str = cand.path.to_string_lossy().into_owned();
        let parsed = if cand.is_toml {
            parse_mcp_servers_from_codex_toml(
                &raw,
                cand.source,
                cand.source_label,
                &path_str,
                existing,
            )
        } else {
            parse_mcp_servers_from_json(
                &raw,
                cand.source,
                cand.source_label,
                &path_str,
                existing,
            )
        };
        for item in parsed {
            let key = (
                item.public.source.to_ascii_lowercase(),
                item.public.name.to_ascii_lowercase(),
            );
            if seen.insert(key) {
                results.push(item);
            }
        }
    }
    results
}

fn shell_quote_arg(arg: &str) -> String {
    if arg.is_empty() {
        return "\"\"".to_string();
    }
    if arg
        .chars()
        .any(|c| c.is_whitespace() || c == '"' || c == '\'' || c == '\\')
    {
        format!("\"{}\"", arg.replace('\\', "\\\\").replace('"', "\\\""))
    } else {
        arg.to_string()
    }
}

fn is_self_gateway(name: &str, endpoint: &str) -> bool {
    if name.trim().eq_ignore_ascii_case("mateone") {
        return true;
    }
    let lower = endpoint.trim().to_ascii_lowercase();
    (lower.contains("127.0.0.1:8084") || lower.contains("localhost:8084") || lower.contains("[::1]:8084"))
        && (lower.starts_with("http://") || lower.starts_with("https://"))
}

fn is_already_imported(name: &str, endpoint: &str, existing: &[LocalMcpServerPublic]) -> bool {
    let ep_norm = endpoint.trim();
    existing.iter().any(|s| {
        s.name.eq_ignore_ascii_case(name.trim())
            || (!ep_norm.is_empty() && s.endpoint_or_command.trim() == ep_norm)
    })
}

fn detect_http_transport(url: &str, explicit_type: Option<&str>) -> String {
    if let Some(tp) = explicit_type.map(|s| s.trim().to_ascii_lowercase()) {
        if tp == "sse" {
            return "sse".to_string();
        }
        if tp == "streamable_http" || tp == "streamable-http" || tp == "http" {
            return "streamable_http".to_string();
        }
    }
    if url.to_ascii_lowercase().contains("/sse") {
        "sse".to_string()
    } else {
        "streamable_http".to_string()
    }
}

fn build_env_bundle(map: &BTreeMap<String, String>) -> (bool, Vec<String>, Option<String>) {
    if map.is_empty() {
        return (false, Vec::new(), None);
    }
    let mut keys: Vec<String> = map.keys().cloned().collect();
    keys.sort();
    let json_str = serde_json::to_string(map).ok();
    (json_str.is_some(), keys, json_str)
}

fn collect_string_map(obj: &Map<String, Value>, target: &mut BTreeMap<String, String>) {
    for (k, v) in obj {
        let val = match v {
            Value::String(s) => s.clone(),
            Value::Number(n) => n.to_string(),
            Value::Bool(b) => b.to_string(),
            _ => continue,
        };
        let key = k.trim();
        if !key.is_empty() && !val.trim().is_empty() {
            target.insert(key.to_string(), val);
        }
    }
}

pub fn parse_mcp_servers_from_json(
    raw: &str,
    source: &str,
    source_label: &str,
    source_path: &str,
    existing: &[LocalMcpServerPublic],
) -> Vec<DiscoveredLocalMcpFull> {
    let Ok(val) = serde_json::from_str::<Value>(raw) else {
        return Vec::new();
    };
    let servers_obj = val
        .get("mcpServers")
        .or_else(|| val.get("servers"))
        .and_then(Value::as_object);
    let Some(map) = servers_obj else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for (raw_name, cfg_val) in map {
        let Some(cfg) = cfg_val.as_object() else {
            continue;
        };
        if cfg.get("disabled").and_then(Value::as_bool) == Some(true)
            || cfg.get("enabled").and_then(Value::as_bool) == Some(false)
        {
            continue;
        }
        let name = raw_name.trim();
        if name.is_empty() {
            continue;
        }

        let explicit_type = cfg.get("type").or_else(|| cfg.get("transport")).and_then(Value::as_str);
        let mut env_map = BTreeMap::new();
        if let Some(env_obj) = cfg.get("env").and_then(Value::as_object) {
            collect_string_map(env_obj, &mut env_map);
        }
        if let Some(hdr_obj) = cfg.get("headers").and_then(Value::as_object) {
            collect_string_map(hdr_obj, &mut env_map);
        }

        let (transport, endpoint) = if let Some(url) = cfg
            .get("url")
            .or_else(|| cfg.get("serverUrl"))
            .or_else(|| cfg.get("httpUrl"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            (detect_http_transport(url, explicit_type), url.to_string())
        } else if let Some(cmd) = cfg
            .get("command")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let mut parts = vec![shell_quote_arg(cmd)];
            if let Some(args) = cfg.get("args").and_then(Value::as_array) {
                for a in args {
                    if let Some(s) = a.as_str() {
                        parts.push(shell_quote_arg(s));
                    }
                }
            }
            ("stdio".to_string(), parts.join(" "))
        } else {
            continue;
        };

        if is_self_gateway(name, &endpoint) {
            continue;
        }

        let (has_env_secret, env_keys, env_json) = build_env_bundle(&env_map);
        let already_imported = is_already_imported(name, &endpoint, existing);
        let display_endpoint = redact_endpoint_secrets(&endpoint);
        out.push(DiscoveredLocalMcpFull {
            public: DiscoveredLocalMcpPublic {
                source: source.to_string(),
                source_label: source_label.to_string(),
                source_path: source_path.to_string(),
                name: name.to_string(),
                transport,
                endpoint_or_command: display_endpoint,
                has_env_secret,
                env_keys,
                already_imported,
            },
            raw_endpoint_or_command: endpoint,
            env_json,
        });
    }
    out
}

#[derive(Default)]
struct TomlMcpDraft {
    command: Option<String>,
    args: Vec<String>,
    url: Option<String>,
    transport: Option<String>,
    disabled: bool,
    env: BTreeMap<String, String>,
}

fn unquote_toml_value(raw: &str) -> String {
    let t = raw.trim();
    if t.len() >= 2 && ((t.starts_with('"') && t.ends_with('"')) || (t.starts_with('\'') && t.ends_with('\''))) {
        let inner = &t[1..t.len() - 1];
        if t.starts_with('"') {
            return inner.replace("\\\"", "\"").replace("\\\\", "\\");
        }
        return inner.to_string();
    }
    t.to_string()
}

fn parse_toml_string_array(raw: &str) -> Vec<String> {
    let t = raw.trim();
    let Some(inner) = t.strip_prefix('[').and_then(|s| s.strip_suffix(']')) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut quote: Option<char> = None;
    let mut escaped = false;
    for ch in inner.chars() {
        if escaped {
            cur.push(ch);
            escaped = false;
            continue;
        }
        if let Some(q) = quote {
            if ch == '\\' && q == '"' {
                escaped = true;
            } else if ch == q {
                quote = None;
            } else {
                cur.push(ch);
            }
            continue;
        }
        match ch {
            '"' | '\'' => quote = Some(ch),
            ',' => {
                let s = cur.trim();
                if !s.is_empty() {
                    out.push(s.to_string());
                }
                cur.clear();
            }
            c => cur.push(c),
        }
    }
    let tail = cur.trim();
    if !tail.is_empty() {
        out.push(tail.to_string());
    }
    out
}

fn strip_toml_inline_comment(line: &str) -> &str {
    let mut quote: Option<char> = None;
    let mut escaped = false;
    for (idx, ch) in line.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        if let Some(q) = quote {
            if ch == '\\' && q == '"' {
                escaped = true;
            } else if ch == q {
                quote = None;
            }
            continue;
        }
        match ch {
            '"' | '\'' => quote = Some(ch),
            '#' => return &line[..idx],
            _ => {}
        }
    }
    line
}

pub fn parse_mcp_servers_from_codex_toml(
    raw: &str,
    source: &str,
    source_label: &str,
    source_path: &str,
    existing: &[LocalMcpServerPublic],
) -> Vec<DiscoveredLocalMcpFull> {
    let mut drafts: BTreeMap<String, TomlMcpDraft> = BTreeMap::new();
    let mut current: Option<(String, Option<String>)> = None;

    for raw_line in raw.lines() {
        let line = strip_toml_inline_comment(raw_line).trim();
        if line.is_empty() {
            continue;
        }
        if let Some(header) = line.strip_prefix('[').and_then(|s| s.strip_suffix(']')) {
            let h = header.trim();
            if let Some(rest) = h.strip_prefix("mcp_servers.") {
                let parts: Vec<&str> = rest.splitn(2, '.').collect();
                let srv_name = unquote_toml_value(parts[0]);
                let sub = parts.get(1).map(|s| s.trim().to_ascii_lowercase());
                if !srv_name.is_empty() {
                    drafts.entry(srv_name.clone()).or_default();
                    current = Some((srv_name, sub));
                    continue;
                }
            }
            current = None;
            continue;
        }
        let Some((ref srv_name, ref sub)) = current else {
            continue;
        };
        let Some((k_raw, v_raw)) = line.split_once('=') else {
            continue;
        };
        let key = unquote_toml_value(k_raw);
        let val = v_raw.trim();
        let draft = drafts.entry(srv_name.clone()).or_default();
        match sub.as_deref() {
            Some("env") | Some("http_headers") => {
                let v = unquote_toml_value(val);
                if !key.is_empty() && !v.is_empty() {
                    draft.env.insert(key, v);
                }
            }
            None => match key.as_str() {
                "command" => draft.command = Some(unquote_toml_value(val)),
                "args" => draft.args = parse_toml_string_array(val),
                "url" => draft.url = Some(unquote_toml_value(val)),
                "type" | "transport" => draft.transport = Some(unquote_toml_value(val)),
                "enabled" => draft.disabled = val.eq_ignore_ascii_case("false"),
                "disabled" => draft.disabled = val.eq_ignore_ascii_case("true"),
                _ => {}
            },
            _ => {}
        }
    }

    let mut out = Vec::new();
    for (name, draft) in drafts {
        if draft.disabled {
            continue;
        }
        let (transport, endpoint) = if let Some(url) = draft
            .url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            (
                detect_http_transport(url, draft.transport.as_deref()),
                url.to_string(),
            )
        } else if let Some(cmd) = draft
            .command
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let mut parts = vec![shell_quote_arg(cmd)];
            for arg in &draft.args {
                parts.push(shell_quote_arg(arg));
            }
            ("stdio".to_string(), parts.join(" "))
        } else {
            continue;
        };

        if is_self_gateway(&name, &endpoint) {
            continue;
        }

        let (has_env_secret, env_keys, env_json) = build_env_bundle(&draft.env);
        let already_imported = is_already_imported(&name, &endpoint, existing);
        let display_endpoint = redact_endpoint_secrets(&endpoint);
        let _ = Path::new(source_path);
        out.push(DiscoveredLocalMcpFull {
            public: DiscoveredLocalMcpPublic {
                source: source.to_string(),
                source_label: source_label.to_string(),
                source_path: source_path.to_string(),
                name,
                transport,
                endpoint_or_command: display_endpoint,
                has_env_secret,
                env_keys,
                already_imported,
            },
            raw_endpoint_or_command: endpoint,
            env_json,
        });
    }
    out
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct McpDuplicateConflict {
    pub id: String,
    pub mateone_id: String,
    pub mateone_name: String,
    pub mateone_endpoint: String,
    pub native_source: String,
    pub native_source_label: String,
    pub native_name: String,
    pub native_endpoint: String,
    pub reason: String,
    pub affects_cli: bool,
}

pub fn extract_mcp_package_key(raw: &str) -> Option<String> {
    let lower = raw.to_ascii_lowercase();
    for tok in lower.split_whitespace() {
        let clean = tok.trim_matches(|c| c == '"' || c == '\'' || c == ',');
        if clean.is_empty() || clean.starts_with('-') {
            continue;
        }
        if matches!(
            clean,
            "npx" | "npm" | "node" | "uvx" | "uv" | "python" | "python3" | "docker" | "run" | "pnpm" | "bunx"
        ) {
            continue;
        }
        let is_pkg = (clean.starts_with('@') && clean.contains('/'))
            || clean.starts_with("mcp-server-")
            || clean.ends_with("-mcp")
            || clean.ends_with("-mcp-server")
            || clean.contains("/github-mcp-server")
            || clean.contains("figma-developer-mcp");
        if is_pkg {
            // Strip trailing @latest / @1.2.3 version tag while preserving leading @scope/name
            let stripped = if let Some(after_scope) = clean.strip_prefix('@') {
                if let Some((pkg, _ver)) = after_scope.split_once('@') {
                    format!("@{pkg}")
                } else {
                    clean.to_string()
                }
            } else {
                clean.split('@').next().unwrap_or(clean).to_string()
            };
            let normalized = stripped.rsplit('/').next().unwrap_or(&stripped);
            if clean.starts_with('@') {
                return Some(stripped);
            }
            return Some(normalized.to_string());
        }
    }
    None
}

pub fn detect_mcp_duplicates(
    existing: &[LocalMcpServerPublic],
    discovered: &[DiscoveredLocalMcpFull],
) -> Vec<McpDuplicateConflict> {
    let mut conflicts = Vec::new();
    let mut seen_ids = HashSet::new();

    for srv in existing {
        if !srv.enabled || is_self_gateway(&srv.name, &srv.endpoint_or_command) {
            continue;
        }
        let srv_ep = srv.endpoint_or_command.trim().to_ascii_lowercase();
        let srv_pkg = extract_mcp_package_key(&srv.endpoint_or_command);

        for nat in discovered {
            let nat_ep = nat.raw_endpoint_or_command.trim().to_ascii_lowercase();
            let nat_pkg = extract_mcp_package_key(&nat.raw_endpoint_or_command);

            let reason = if !srv_ep.is_empty() && srv_ep == nat_ep {
                Some("endpoint")
            } else if srv_pkg.is_some() && srv_pkg == nat_pkg {
                Some("package")
            } else if srv.name.trim().eq_ignore_ascii_case(nat.public.name.trim()) {
                Some("name")
            } else {
                None
            };

            let Some(reason_str) = reason else {
                continue;
            };
            let conflict_id = format!(
                "{}:{}:{}",
                srv.id, nat.public.source, nat.public.name
            );
            if !seen_ids.insert(conflict_id.clone()) {
                continue;
            }
            let affects_cli = matches!(nat.public.source.as_str(), "claude-code" | "codex");
            conflicts.push(McpDuplicateConflict {
                id: conflict_id,
                mateone_id: srv.id.clone(),
                mateone_name: srv.name.clone(),
                mateone_endpoint: redact_endpoint_secrets(&srv.endpoint_or_command),
                native_source: nat.public.source.clone(),
                native_source_label: nat.public.source_label.clone(),
                native_name: nat.public.name.clone(),
                native_endpoint: nat.public.endpoint_or_command.clone(),
                reason: reason_str.to_string(),
                affects_cli,
            });
        }
    }

    conflicts.sort_by(|a, b| {
        b.affects_cli
            .cmp(&a.affects_cli)
            .then_with(|| a.mateone_name.to_ascii_lowercase().cmp(&b.mateone_name.to_ascii_lowercase()))
            .then_with(|| a.native_source.cmp(&b.native_source))
    });
    conflicts
}

pub fn discover_mcp_duplicates(existing: &[LocalMcpServerPublic]) -> Vec<McpDuplicateConflict> {
    let discovered = discover_local_mcps_full(existing);
    detect_mcp_duplicates(existing, &discovered)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn existing_sample() -> Vec<LocalMcpServerPublic> {
        vec![LocalMcpServerPublic {
            id: "lmcp_1".into(),
            name: "existing-github".into(),
            transport: "stdio".into(),
            endpoint_or_command: "npx -y @modelcontextprotocol/server-github".into(),
            has_env_secret: true,
            env_keys: vec!["GITHUB_PERSONAL_ACCESS_TOKEN".into()],
            enabled: true,
            created_at: 0,
            last_probe_status: None,
            last_probe_error: None,
            last_probed_at: None,
            cached_tools: Vec::new(),
        }]
    }

    #[test]
    fn parses_claude_and_cursor_json_configs_and_redacts_public_secrets() {
        let raw = r#"{
          "mcpServers": {
            "mateone": { "type": "http", "url": "http://127.0.0.1:8084/mcp" },
            "filesystem": {
              "command": "npx",
              "args": ["-y", "@modelcontextprotocol/server-filesystem", "/tmp/my docs"],
              "env": { "API_KEY": "super-secret" }
            },
            "remote_sse": {
              "url": "https://example.com/sse",
              "headers": { "Authorization": "Bearer xyz" }
            },
            "disabled_srv": { "command": "npx", "args": ["foo"], "disabled": true },
            "existing-github": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-github"] }
          }
        }"#;
        let items = parse_mcp_servers_from_json(
            raw,
            "claude-desktop",
            "Claude Desktop",
            "/tmp/claude.json",
            &existing_sample(),
        );
        assert_eq!(items.len(), 3);

        let fs_item = items.iter().find(|i| i.public.name == "filesystem").unwrap();
        assert_eq!(fs_item.public.transport, "stdio");
        assert!(fs_item.public.endpoint_or_command.contains("\"/tmp/my docs\""));
        assert!(fs_item.public.has_env_secret);
        assert_eq!(fs_item.public.env_keys, vec!["API_KEY"]);
        let pub_json = serde_json::to_string(&fs_item.public).unwrap();
        assert!(!pub_json.contains("super-secret"));
        assert!(fs_item.env_json.as_deref().unwrap().contains("super-secret"));

        let sse = items.iter().find(|i| i.public.name == "remote_sse").unwrap();
        assert_eq!(sse.public.transport, "sse");
        assert_eq!(sse.public.env_keys, vec!["Authorization"]);

        let gh = items.iter().find(|i| i.public.name == "existing-github").unwrap();
        assert!(gh.public.already_imported);
    }

    #[test]
    fn parses_codex_toml_mcp_servers_and_env_tables() {
        let toml = r#"
[mcp_servers.context7]
command = "npx"
args = ["-y", "@upstash/context7-mcp@latest"] # inline comment

[mcp_servers.context7.env]
CONTEXT7_API_KEY = "ctx-secret-1"

[mcp_servers.mateone]
url = "http://127.0.0.1:8084/mcp"

[mcp_servers.remote]
url = "https://mcp.example.com/v1"

[mcp_servers.remote.http_headers]
X-Token = "hdr-secret"

[mcp_servers.off_srv]
command = "npx"
args = ["nope"]
enabled = false
"#;
        let items = parse_mcp_servers_from_codex_toml(
            toml,
            "codex",
            "Codex CLI",
            "/tmp/config.toml",
            &[],
        );
        assert_eq!(items.len(), 2);
        let c7 = items.iter().find(|i| i.public.name == "context7").unwrap();
        assert_eq!(c7.public.transport, "stdio");
        assert_eq!(c7.public.endpoint_or_command, "npx -y @upstash/context7-mcp@latest");
        assert_eq!(c7.public.env_keys, vec!["CONTEXT7_API_KEY"]);
        assert!(!serde_json::to_string(&c7.public).unwrap().contains("ctx-secret-1"));

        let remote = items.iter().find(|i| i.public.name == "remote").unwrap();
        assert_eq!(remote.public.transport, "streamable_http");
        assert_eq!(remote.public.env_keys, vec!["X-Token"]);
    }

    #[test]
    fn redacts_inline_cli_secret_flags_for_public_preview() {
        assert_eq!(
            redact_endpoint_secrets("npx -y figma-mcp --figma-api-key secret_123 --stdio"),
            "npx -y figma-mcp --figma-api-key *** --stdio"
        );
        assert_eq!(
            redact_endpoint_secrets("npx -y my-mcp --token=tok_abc --mode ro"),
            "npx -y my-mcp --token=*** --mode ro"
        );
        assert_eq!(
            redact_endpoint_secrets(r#"npx -y @modelcontextprotocol/server-filesystem "/tmp/my docs""#),
            r#"npx -y @modelcontextprotocol/server-filesystem "/tmp/my docs""#
        );
        assert_eq!(
            redact_endpoint_secrets("npx -y @modelcontextprotocol/server-postgres postgresql://admin:s3cr3t@localhost:5432/db"),
            "npx -y @modelcontextprotocol/server-postgres postgresql://admin:***@localhost:5432/db"
        );
        assert_eq!(
            redact_endpoint_secrets("docker run -i -e TOKEN=xyz -e GITHUB_PERSONAL_ACCESS_TOKEN --env=API_KEY=abc img"),
            "docker run -i -e TOKEN=*** -e GITHUB_PERSONAL_ACCESS_TOKEN --env=API_KEY=*** img"
        );
    }

    #[test]
    fn detects_duplicate_mcps_by_endpoint_package_and_name_and_skips_disabled() {
        let existing = vec![
            LocalMcpServerPublic {
                id: "m_pw".into(),
                name: "Playwright UI".into(),
                transport: "stdio".into(),
                endpoint_or_command: "npx -y @playwright/mcp@latest".into(),
                has_env_secret: false,
                env_keys: vec![],
                enabled: true,
                created_at: 0,
                last_probe_status: None,
                last_probe_error: None,
                last_probed_at: None,
                cached_tools: vec![],
            },
            LocalMcpServerPublic {
                id: "m_gh".into(),
                name: "github".into(),
                transport: "stdio".into(),
                endpoint_or_command: "npx -y @modelcontextprotocol/server-github".into(),
                has_env_secret: false,
                env_keys: vec![],
                enabled: true,
                created_at: 0,
                last_probe_status: None,
                last_probe_error: None,
                last_probed_at: None,
                cached_tools: vec![],
            },
            LocalMcpServerPublic {
                id: "m_fig".into(),
                name: "Figma Local".into(),
                transport: "stdio".into(),
                endpoint_or_command: "npx -y figma-developer-mcp --figma-api-key secret_a".into(),
                has_env_secret: false,
                env_keys: vec![],
                enabled: true,
                created_at: 0,
                last_probe_status: None,
                last_probe_error: None,
                last_probed_at: None,
                cached_tools: vec![],
            },
            LocalMcpServerPublic {
                id: "m_off".into(),
                name: "disabled-pw".into(),
                transport: "stdio".into(),
                endpoint_or_command: "npx -y @playwright/mcp".into(),
                has_env_secret: false,
                env_keys: vec![],
                enabled: false,
                created_at: 0,
                last_probe_status: None,
                last_probe_error: None,
                last_probed_at: None,
                cached_tools: vec![],
            },
            LocalMcpServerPublic {
                id: "m_gw".into(),
                name: "MateOne Rust MCP Gateway".into(),
                transport: "streamable_http".into(),
                endpoint_or_command: "http://127.0.0.1:8084/mcp".into(),
                has_env_secret: false,
                env_keys: vec![],
                enabled: true,
                created_at: 0,
                last_probe_status: None,
                last_probe_error: None,
                last_probed_at: None,
                cached_tools: vec![],
            },
        ];

        let discovered = vec![
            DiscoveredLocalMcpFull {
                public: DiscoveredLocalMcpPublic {
                    source: "codex".into(),
                    source_label: "Codex CLI".into(),
                    source_path: "/tmp/config.toml".into(),
                    name: "pw-codex".into(),
                    transport: "stdio".into(),
                    endpoint_or_command: "npx -y @playwright/mcp".into(),
                    has_env_secret: false,
                    env_keys: vec![],
                    already_imported: false,
                },
                raw_endpoint_or_command: "npx -y @playwright/mcp".into(),
                env_json: None,
            },
            DiscoveredLocalMcpFull {
                public: DiscoveredLocalMcpPublic {
                    source: "cursor".into(),
                    source_label: "Cursor".into(),
                    source_path: "/tmp/mcp.json".into(),
                    name: "github".into(),
                    transport: "stdio".into(),
                    endpoint_or_command: "docker run ghcr.io/github/github-mcp-server".into(),
                    has_env_secret: true,
                    env_keys: vec!["GITHUB_PERSONAL_ACCESS_TOKEN".into()],
                    already_imported: true,
                },
                raw_endpoint_or_command: "docker run ghcr.io/github/github-mcp-server".into(),
                env_json: None,
            },
            DiscoveredLocalMcpFull {
                public: DiscoveredLocalMcpPublic {
                    source: "cursor".into(),
                    source_label: "Cursor".into(),
                    source_path: "/tmp/mcp.json".into(),
                    name: "Framelink Figma".into(),
                    transport: "stdio".into(),
                    endpoint_or_command: "npx -y figma-developer-mcp --figma-api-key ***".into(),
                    has_env_secret: false,
                    env_keys: vec![],
                    already_imported: false,
                },
                raw_endpoint_or_command: "npx -y figma-developer-mcp --figma-api-key secret_b".into(),
                env_json: None,
            },
        ];

        let conflicts = detect_mcp_duplicates(&existing, &discovered);
        assert_eq!(conflicts.len(), 3);
        // Codex CLI conflict must sort first because affects_cli = true
        assert_eq!(conflicts[0].native_source, "codex");
        assert_eq!(conflicts[0].reason, "package");
        assert!(conflicts[0].affects_cli);

        let gh = conflicts.iter().find(|c| c.mateone_id == "m_gh").unwrap();
        assert_eq!(gh.reason, "name");
        assert!(!gh.affects_cli);

        let fig = conflicts.iter().find(|c| c.mateone_id == "m_fig").unwrap();
        assert_eq!(fig.reason, "package");
        assert!(!fig.mateone_endpoint.contains("secret_a"));
        assert!(!fig.native_endpoint.contains("secret_b"));
    }
}
