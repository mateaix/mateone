use std::collections::HashMap;
use std::sync::OnceLock;

use chrono::{DateTime, Utc};
use parking_lot::RwLock;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const STRICT_SANDBOX_CSP: &str = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HtmlCspReport {
    pub valid: bool,
    pub violations: Vec<String>,
    pub recommended_csp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RichAnswerSanitizeResult {
    pub sanitized: String,
    pub stripped_elements: usize,
    pub stripped_attributes: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpAppViewStateEntry {
    pub session_id: String,
    pub plugin_id: String,
    pub view_key: String,
    pub state: Value,
    pub updated_at: DateTime<Utc>,
}

#[derive(Default)]
pub struct McpAppViewStateStore {
    states: RwLock<HashMap<(String, String, String), McpAppViewStateEntry>>,
}

impl McpAppViewStateStore {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn upsert(
        &self,
        session_id: impl Into<String>,
        plugin_id: impl Into<String>,
        view_key: impl Into<String>,
        state: Value,
    ) -> McpAppViewStateEntry {
        let session_id = session_id.into();
        let plugin_id = plugin_id.into();
        let view_key = view_key.into();
        let entry = McpAppViewStateEntry {
            session_id: session_id.clone(),
            plugin_id: plugin_id.clone(),
            view_key: view_key.clone(),
            state,
            updated_at: Utc::now(),
        };
        self.states
            .write()
            .insert((session_id, plugin_id, view_key), entry.clone());
        entry
    }

    pub fn get(
        &self,
        session_id: &str,
        plugin_id: &str,
        view_key: &str,
    ) -> Option<McpAppViewStateEntry> {
        self.states
            .read()
            .get(&(
                session_id.to_string(),
                plugin_id.to_string(),
                view_key.to_string(),
            ))
            .cloned()
    }

    pub fn list_for_session(&self, session_id: &str) -> Vec<McpAppViewStateEntry> {
        let mut out: Vec<_> = self
            .states
            .read()
            .values()
            .filter(|entry| entry.session_id == session_id)
            .cloned()
            .collect();
        out.sort_by(|a, b| a.plugin_id.cmp(&b.plugin_id).then(a.view_key.cmp(&b.view_key)));
        out
    }
}

fn external_url_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r#"(?i)(?:src|href|action|data)\s*=\s*['"]?\s*(?:https?:|//)"#).unwrap()
    })
}

fn network_call_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)\b(?:fetch\s*\(|XMLHttpRequest\b|WebSocket\b|EventSource\b|navigator\.sendBeacon\b)")
            .unwrap()
    })
}

fn forbidden_tag_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?is)<\s*(?:iframe|object|embed|base|meta)\b").unwrap())
}

fn inline_handler_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r#"(?i)\son[a-z]{2,24}\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)"#).unwrap())
}

fn script_uri_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)(?:javascript|vbscript)\s*:").unwrap())
}

fn dangerous_block_regexes() -> &'static Vec<Regex> {
    static RE: OnceLock<Vec<Regex>> = OnceLock::new();
    RE.get_or_init(|| {
        ["script", "iframe", "object", "embed", "style"]
            .into_iter()
            .map(|tag| {
                Regex::new(&format!(r"(?is)<\s*{tag}\b[^>]*>.*?<\s*/\s*{tag}\s*>")).unwrap()
            })
            .collect()
    })
}

fn void_dangerous_tag_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?is)<\s*(?:script|iframe|object|embed|base|link)\b[^>]*>").unwrap())
}

pub fn validate_html_csp(html: &str) -> HtmlCspReport {
    let mut violations = Vec::new();
    if external_url_re().is_match(html) {
        violations.push("External http/https resource URL is forbidden in sandboxed MCP HTML".to_string());
    }
    if network_call_re().is_match(html) {
        violations.push("Outbound network API call (fetch/XHR/WebSocket) is forbidden".to_string());
    }
    if forbidden_tag_re().is_match(html) {
        violations.push("Forbidden HTML tag (iframe/object/embed/base/meta) detected".to_string());
    }
    if inline_handler_re().is_match(html) {
        violations.push("Inline DOM event handler attribute (on*=) is forbidden".to_string());
    }
    if script_uri_re().is_match(html) {
        violations.push("Executable javascript:/vbscript: URI scheme is forbidden".to_string());
    }
    HtmlCspReport {
        valid: violations.is_empty(),
        violations,
        recommended_csp: STRICT_SANDBOX_CSP.to_string(),
    }
}

pub fn sanitize_rich_answer(input: &str) -> RichAnswerSanitizeResult {
    let mut stripped_elements = 0usize;
    let mut stripped_attributes = 0usize;

    let mut current = input.to_string();
    for re in dangerous_block_regexes() {
        current = re
            .replace_all(&current, |_: &regex::Captures| {
                stripped_elements += 1;
                ""
            })
            .into_owned();
    }
    let step2 = void_dangerous_tag_re().replace_all(&current, |_: &regex::Captures| {
        stripped_elements += 1;
        ""
    });
    let step3 = inline_handler_re().replace_all(&step2, |_: &regex::Captures| {
        stripped_attributes += 1;
        ""
    });
    let step4 = script_uri_re().replace_all(&step3, |_: &regex::Captures| {
        stripped_attributes += 1;
        "blocked:"
    });

    RichAnswerSanitizeResult {
        sanitized: step4.into_owned(),
        stripped_elements,
        stripped_attributes,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_sandboxed_html_csp_and_flags_violations() {
        let safe = validate_html_csp("<div><h1>Chart</h1><canvas id=\"c\"></canvas></div>");
        assert!(safe.valid);
        assert!(safe.violations.is_empty());

        let unsafe_html = validate_html_csp(
            r#"<div onclick="alert(1)"><script src="https://evil.test/x.js"></script><script>fetch('/api')</script></div>"#,
        );
        assert!(!unsafe_html.valid);
        assert!(unsafe_html.violations.len() >= 3);
    }

    #[test]
    fn sanitizes_rich_answer_while_keeping_markdown() {
        let dirty = "## Summary\n<script>alert(1)</script><p onmouseover=\"steal()\">Hello [link](javascript:alert(2))</p>\n```rust\nfn main() {}\n```";
        let clean = sanitize_rich_answer(dirty);
        assert!(!clean.sanitized.contains("<script"));
        assert!(!clean.sanitized.contains("onmouseover"));
        assert!(!clean.sanitized.contains("javascript:"));
        assert!(clean.sanitized.contains("## Summary"));
        assert!(clean.sanitized.contains("fn main() {}"));
        assert!(clean.stripped_elements >= 1);
        assert!(clean.stripped_attributes >= 2);
    }

    #[test]
    fn stores_and_queries_mcp_app_view_states() {
        let store = McpAppViewStateStore::new();
        store.upsert("sess-1", "kanban", "board", serde_json::json!({"column": "done"}));
        let fetched = store.get("sess-1", "kanban", "board").unwrap();
        assert_eq!(fetched.state["column"], "done");
        assert_eq!(store.list_for_session("sess-1").len(), 1);
    }
}
