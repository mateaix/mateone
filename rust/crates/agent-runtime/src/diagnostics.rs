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

fn redact_bearer_and_jwts(input: &str) -> String {
    let mut tokens: Vec<String> = Vec::new();
    let mut prev_was_bearer = false;

    for word in input.split(' ') {
        let clean = word.trim();
        let lower = clean.to_lowercase();
        if prev_was_bearer && clean.len() >= 10 {
            tokens.push("[redacted-token]".to_string());
            prev_was_bearer = false;
            continue;
        }
        prev_was_bearer = lower == "bearer";

        if clean.starts_with("eyJ") && clean.matches('.').count() >= 2 && clean.len() >= 24 {
            tokens.push("[redacted-jwt]".to_string());
            continue;
        }

        if let Some(eq_idx) = clean.find('=') {
            let key_lower = clean[..eq_idx].to_lowercase();
            let val = &clean[eq_idx + 1..];
            if !val.is_empty()
                && (key_lower.contains("api_key")
                    || key_lower.contains("apikey")
                    || key_lower.contains("token")
                    || key_lower.contains("secret")
                    || key_lower.contains("password")
                    || key_lower.contains("jwt")
                    || (val.starts_with("eyJ") && val.matches('.').count() >= 2 && val.len() >= 24))
            {
                tokens.push(format!("{}=[redacted]", &clean[..eq_idx]));
                continue;
            }
        }

        tokens.push(word.to_string());
    }

    tokens.join(" ")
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
    redacted = redact_prefixed_tokens(&redacted);
    redact_bearer_and_jwts(&redacted)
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
}
