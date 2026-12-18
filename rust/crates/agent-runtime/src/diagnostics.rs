use std::collections::HashSet;
use std::path::PathBuf;

use chrono::Utc;
use serde::{Deserialize, Serialize};

use crate::cli_adapter::inspect_local_cli_harnesses;
use crate::process_monitor::collect_runtime_resources;
use crate::server::RuntimeAppState;

const TOKEN_PREFIXES: &[&str] = &[
    "sk-ant-",
    "sk-proj-",
    "sk-",
    "github_pat_",
    "ghp_",
    "gho_",
    "ghu_",
    "ghs_",
    "glpat-",
    "xoxb-",
    "xoxp-",
    "xoxa-",
    "AIza",
    "AKIA",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticCliSummary {
    pub kind: String,
    pub display_name: String,
    pub installed: bool,
    pub version: Option<String>,
    pub logged_in: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticBundle {
    pub generated_at_ms: i64,
    pub app_version: String,
    pub os: String,
    pub arch: String,
    pub daemon_pid: u32,
    pub daemon_memory_mb: f64,
    pub in_flight_turns: usize,
    pub idle_acp_processes: usize,
    pub idle_codex_processes: usize,
    pub local_sessions_count: usize,
    pub local_cli_summary: Vec<DiagnosticCliSummary>,
    pub recent_daemon_log_lines: Vec<String>,
}

fn is_token_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.' | b'+' | b'/' | b'=')
}

fn redact_prefixed_tokens(input: &str) -> String {
    let mut out = input.to_string();
    for prefix in TOKEN_PREFIXES {
        let mut cursor = 0;
        let mut rebuilt = String::with_capacity(out.len());
        while let Some(rel_idx) = out[cursor..].find(prefix) {
            let start = cursor + rel_idx;
            let prev_ok = start == 0
                || !out.as_bytes()[start - 1].is_ascii_alphanumeric();
            let after_prefix = start + prefix.len();
            let bytes = out.as_bytes();
            let mut end = after_prefix;
            while end < bytes.len() && is_token_char(bytes[end]) {
                end += 1;
            }
            if prev_ok && end.saturating_sub(after_prefix) >= 8 {
                rebuilt.push_str(&out[cursor..start]);
                rebuilt.push_str("[redacted-secret]");
                cursor = end;
            } else {
                rebuilt.push_str(&out[cursor..after_prefix]);
                cursor = after_prefix;
            }
        }
        rebuilt.push_str(&out[cursor..]);
        out = rebuilt;
    }
    out
}

fn redact_pem_blocks(input: &str) -> String {
    let mut out = input.to_string();
    while let Some(begin) = out.find("-----BEGIN ") {
        let rest = &out[begin..];
        let Some(header_end) = rest.find("PRIVATE KEY-----") else {
            break;
        };
        let after_header = begin + header_end + "PRIVATE KEY-----".len();
        let end_pos = if let Some(end_rel) = out[after_header..].find("-----END ") {
            let after_end_kw = after_header + end_rel;
            out[after_end_kw..]
                .find("-----")
                .map(|tail| {
                    let first = after_end_kw + tail + 5;
                    out[first..]
                        .find("-----")
                        .map(|tail2| first + tail2 + 5)
                        .unwrap_or(out.len())
                })
                .unwrap_or(out.len())
        } else {
            out.len()
        };
        out.replace_range(begin..end_pos, "[redacted-private-key]");
    }
    out
}

fn redact_credentialed_urls(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut cursor = 0;
    while let Some(rel) = input[cursor..].find("://") {
        let scheme_end = cursor + rel + 3;
        out.push_str(&input[cursor..scheme_end]);
        let rest = &input[scheme_end..];
        let boundary = rest
            .find(|c: char| c.is_whitespace() || matches!(c, '/' | '"' | '\'' | '<' | '>' | ')'))
            .unwrap_or(rest.len());
        let authority = &rest[..boundary];
        if let Some(at_pos) = authority.rfind('@') {
            if authority[..at_pos].contains(':') {
                out.push_str("[redacted-credential]@");
                out.push_str(&authority[at_pos + 1..]);
                cursor = scheme_end + boundary;
                continue;
            }
        }
        out.push_str(authority);
        cursor = scheme_end + boundary;
    }
    out.push_str(&input[cursor..]);
    out
}

fn looks_like_secret_key(raw_key: &str) -> bool {
    let lower = raw_key
        .trim()
        .trim_matches(|c| matches!(c, '"' | '\'' | ',' | '{' | '('))
        .to_lowercase();
    lower.contains("api_key")
        || lower.contains("apikey")
        || lower.contains("access_token")
        || lower.contains("refresh_token")
        || lower.contains("client_secret")
        || lower.contains("private_key")
        || lower.ends_with("token")
        || lower.ends_with("secret")
        || lower.ends_with("password")
        || lower == "jwt"
        || lower.ends_with("_jwt")
}

fn redact_secret_assignments_and_jwts(input: &str) -> String {
    // 1. Scan for whitespace- or punctuation-delimited Bearer <token> and eyJ... JWTs.
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        // Bearer <token> (case-insensitive)
        if i + 6 < bytes.len()
            && input[i..].get(..6).is_some_and(|s| s.eq_ignore_ascii_case("bearer"))
            && (i == 0 || !bytes[i - 1].is_ascii_alphanumeric())
            && bytes[i + 6].is_ascii_whitespace()
        {
            let mut j = i + 6;
            while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            let tok_start = j;
            while j < bytes.len() && is_token_char(bytes[j]) {
                j += 1;
            }
            if j.saturating_sub(tok_start) >= 10 {
                out.push_str(&input[i..tok_start]);
                out.push_str("[redacted-token]");
                i = j;
                continue;
            }
        }

        // Bare/prefixed JWT `eyJ...`
        if bytes[i..].starts_with(b"eyJ") && (i == 0 || !bytes[i - 1].is_ascii_alphanumeric()) {
            let mut j = i;
            let mut dots = 0usize;
            while j < bytes.len() && is_token_char(bytes[j]) {
                if bytes[j] == b'.' {
                    dots += 1;
                }
                j += 1;
            }
            if dots >= 2 && j.saturating_sub(i) >= 24 {
                out.push_str("[redacted-jwt]");
                i = j;
                continue;
            }
        }

        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }

    // 2. Redact `key=value`, `key="value"`, and JSON `"key": "value"` assignments preserving delimiters.
    let mut result = String::with_capacity(out.len());
    let mut cur = 0;
    let out_bytes = out.as_bytes();
    while cur < out_bytes.len() {
        let sep_pos = out[cur..].find(['=', ':']);
        let Some(rel_sep) = sep_pos else {
            result.push_str(&out[cur..]);
            break;
        };
        let sep_idx = cur + rel_sep;
        let sep_char = out_bytes[sep_idx] as char;

        // Walk back to start of key identifier (skipping optional closing quote before `:` or `=`).
        let mut key_end = sep_idx;
        while key_end > cur && out_bytes[key_end - 1] == b' ' {
            key_end -= 1;
        }
        let mut key_start = key_end;
        if key_start > cur && matches!(out_bytes[key_start - 1], b'"' | b'\'') {
            let quote = out_bytes[key_start - 1];
            if let Some(open_q) = out[cur..key_start - 1].rfind(quote as char) {
                key_start = cur + open_q;
            }
        } else {
            while key_start > cur
                && (out_bytes[key_start - 1].is_ascii_alphanumeric()
                    || matches!(out_bytes[key_start - 1], b'_' | b'-'))
            {
                key_start -= 1;
            }
        }

        let key_slice = &out[key_start..key_end];
        if !looks_like_secret_key(key_slice) || (sep_char == ':' && out[sep_idx..].starts_with("://"))
        {
            result.push_str(&out[cur..sep_idx + 1]);
            cur = sep_idx + 1;
            continue;
        }

        // Preserve optional whitespace after `=` or `:`
        let mut val_start = sep_idx + 1;
        while val_start < out_bytes.len() && out_bytes[val_start] == b' ' {
            val_start += 1;
        }
        if val_start >= out_bytes.len() {
            result.push_str(&out[cur..]);
            break;
        }

        let val_end = if matches!(out_bytes[val_start], b'"' | b'\'') {
            let quote = out_bytes[val_start];
            let mut k = val_start + 1;
            while k < out_bytes.len() && out_bytes[k] != quote {
                if out_bytes[k] == b'\\' && k + 1 < out_bytes.len() {
                    k += 2;
                } else {
                    k += 1;
                }
            }
            if k < out_bytes.len() {
                k + 1
            } else {
                k
            }
        } else {
            let mut k = val_start;
            while k < out_bytes.len()
                && !out_bytes[k].is_ascii_whitespace()
                && !matches!(out_bytes[k], b'&' | b',' | b';' | b'}' | b')' | b'>')
            {
                k += 1;
            }
            k
        };

        if val_end > val_start {
            result.push_str(&out[cur..val_start]);
            if matches!(out_bytes[val_start], b'"' | b'\'') {
                result.push_str("\"[redacted]\"");
            } else {
                result.push_str("[redacted]");
            }
            cur = val_end;
        } else {
            result.push_str(&out[cur..sep_idx + 1]);
            cur = sep_idx + 1;
        }
    }

    result
}

pub fn redact_sensitive_text(input: &str) -> String {
    let mut redacted = input.to_string();
    if let Ok(home) = std::env::var("HOME") {
        let trimmed = home.trim();
        if trimmed.len() > 1 {
            redacted = redacted.replace(trimmed, "~");
        }
    }
    if let Ok(user_profile) = std::env::var("USERPROFILE") {
        let trimmed = user_profile.trim();
        if trimmed.len() > 1 {
            redacted = redacted.replace(trimmed, "~");
        }
    }
    redacted = redact_pem_blocks(&redacted);
    redacted = redact_credentialed_urls(&redacted);
    redacted = redact_prefixed_tokens(&redacted);
    redact_secret_assignments_and_jwts(&redacted)
}

fn read_redacted_daemon_log_tail(max_lines: usize) -> Vec<String> {
    let base_dir = std::env::var_os("MATEONE_DATA_DIR")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var_os("HOME")
                .or_else(|| std::env::var_os("USERPROFILE"))
                .map(|h| PathBuf::from(h).join(".mateone"))
        });
    let Some(log_path) = base_dir.map(|d| d.join("logs").join("desktop-daemon.log")) else {
        return Vec::new();
    };
    let Ok(raw) = std::fs::read_to_string(&log_path) else {
        return Vec::new();
    };
    let all_lines: Vec<&str> = raw.lines().collect();
    let skip = all_lines.len().saturating_sub(max_lines);
    all_lines
        .into_iter()
        .skip(skip)
        .map(redact_sensitive_text)
        .collect()
}

pub async fn collect_diagnostic_bundle(state: &RuntimeAppState) -> DiagnosticBundle {
    let active_turns = state.active_cli_turns.clone();
    let (res, recent_daemon_log_lines) = tokio::task::spawn_blocking(move || {
        (
            collect_runtime_resources(&active_turns),
            read_redacted_daemon_log_tail(80),
        )
    })
    .await
    .unwrap_or_else(|_| {
        (
            collect_runtime_resources(&state.active_cli_turns),
            Vec::new(),
        )
    });
    let stats = state.local_store.stats();
    let mut seen_kinds = HashSet::new();
    let cli_summary = inspect_local_cli_harnesses()
        .await
        .into_iter()
        .filter(|h| seen_kinds.insert(h.kind.clone()))
        .map(|h| DiagnosticCliSummary {
            kind: h.kind,
            display_name: h.display_name,
            installed: h.available,
            version: h.version.as_deref().map(redact_sensitive_text),
            logged_in: h.logged_in,
        })
        .collect();

    DiagnosticBundle {
        generated_at_ms: Utc::now().timestamp_millis(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        daemon_pid: res.daemon_pid,
        daemon_memory_mb: res.daemon_memory_mb,
        in_flight_turns: res.in_flight_turns,
        idle_acp_processes: res.acp_pool.idle_processes,
        idle_codex_processes: res.codex_pool.idle_processes,
        local_sessions_count: stats.sessions_count,
        local_cli_summary: cli_summary,
        recent_daemon_log_lines,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scrubs_api_keys_bearer_tokens_jwts_and_home_paths() {
        let home = std::env::var("HOME").unwrap_or_else(|_| "/Users/example".to_string());
        let sk_sample = format!("sk-proj-{}", "1234567890abcdef");
        let gh_sample = format!("ghp_{}", "abcdefghijklmnopqrstuv");
        let raw = format!(
            "Failed call to {home}/project/secret with {sk_sample} and {gh_sample} and Authorization: Bearer secretToken987654321 and jwt=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.sig1234567890 api_key=my_secret_key_value"
        );
        let cleaned = redact_sensitive_text(&raw);
        assert!(!cleaned.contains(&sk_sample));
        assert!(!cleaned.contains(&gh_sample));
        assert!(!cleaned.contains("secretToken987654321"));
        assert!(!cleaned.contains("my_secret_key_value"));
        assert!(!cleaned.contains("sig1234567890"));
        if home.len() > 1 {
            assert!(!cleaned.contains(&home));
            assert!(cleaned.contains("~/project/secret"));
        }
        assert!(cleaned.contains("[redacted-secret]"));
        assert!(cleaned.contains("[redacted-token]"));
    }

    #[test]
    fn scrubs_json_query_urls_tabs_and_pem_blocks() {
        let pem = format!(
            "-----BEGIN RSA {}-----\nMIIEowIBAAKCAQE...\n-----END RSA {}-----",
            "PRIVATE KEY", "PRIVATE KEY"
        );
        let input = format!(
            "url=https://alice:s3cr3tPass@example.com/repo?api_key=val123&ok=1\n\
             header:\tBearer\tmySecretBearerTok999\n\
             {{\"accessToken\":\"tok_value_999\",\"note\":\"ok\"}}\n\
             {pem}"
        );
        let cleaned = redact_sensitive_text(&input);
        assert!(!cleaned.contains("s3cr3tPass"));
        assert!(!cleaned.contains("val123"));
        assert!(!cleaned.contains("mySecretBearerTok999"));
        assert!(!cleaned.contains("tok_value_999"));
        assert!(!cleaned.contains("MIIEowIBAAKCAQE"));
        assert!(cleaned.contains("[redacted-credential]@example.com/repo"));
        assert!(cleaned.contains("&ok=1"));
        assert!(cleaned.contains("[redacted-private-key]"));
    }
}
