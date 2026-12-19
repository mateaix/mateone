use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

const MAX_AUDIT_EVENTS: usize = 50;

const API_KEY_PREFIXES: &[(&str, &str)] = &[
    ("sk-ant-", "Anthropic API Key"),
    ("sk-proj-", "OpenAI Project Key"),
    ("sk-", "API Secret Key"),
    ("github_pat_", "GitHub Fine-Grained Token"),
    ("ghp_", "GitHub Personal Token"),
    ("gho_", "GitHub OAuth Token"),
    ("glpat-", "GitLab Personal Token"),
    ("xoxb-", "Slack Bot Token"),
    ("xoxp-", "Slack User Token"),
    ("AIza", "Google API Key"),
    ("AKIA", "AWS Access Key"),
];

const PROTOCOL_METADATA_KEYS: &[&str] = &[
    "model",
    "role",
    "type",
    "id",
    "name",
    "tool_use_id",
    "tool_call_id",
    "finish_reason",
    "stop_reason",
    "object",
    "index",
];

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DlpAction {
    Off,
    AuditOnly,
    #[default]
    Redact,
    RouteLocal,
    Block,
}

impl DlpAction {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::AuditOnly => "audit_only",
            Self::Redact => "redact",
            Self::RouteLocal => "route_local",
            Self::Block => "block",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DlpConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub action: DlpAction,
    #[serde(default = "default_true")]
    pub reversible_redaction: bool,
    #[serde(default)]
    pub strict_local_only: bool,
    #[serde(default = "default_true")]
    pub exempt_local_upstreams: bool,
    #[serde(default = "default_true")]
    pub detect_api_keys: bool,
    #[serde(default = "default_true")]
    pub detect_private_keys: bool,
    #[serde(default = "default_true")]
    pub detect_credentials_and_jwts: bool,
    #[serde(default = "default_true")]
    pub detect_private_ips: bool,
    #[serde(default = "default_true")]
    pub detect_pii: bool,
    #[serde(default)]
    pub custom_terms: Vec<String>,
}

impl Default for DlpConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            action: DlpAction::Redact,
            reversible_redaction: true,
            strict_local_only: false,
            exempt_local_upstreams: true,
            detect_api_keys: true,
            detect_private_keys: true,
            detect_credentials_and_jwts: true,
            detect_private_ips: true,
            detect_pii: true,
            custom_terms: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DlpFinding {
    pub category: String,
    pub label: String,
    pub preview_masked: String,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DlpAuditEvent {
    pub id: String,
    pub timestamp_ms: i64,
    pub endpoint: String,
    pub model: String,
    pub target_upstream: String,
    pub action_taken: String,
    pub findings_count: usize,
    pub categories: Vec<String>,
    pub restored_in_response: bool,
    pub local_rerouted: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DlpLedger {
    #[serde(default)]
    pub config: DlpConfig,
    #[serde(default)]
    pub total_scanned: u64,
    #[serde(default)]
    pub total_hits: u64,
    #[serde(default)]
    pub total_redacted: u64,
    #[serde(default)]
    pub total_local_rerouted: u64,
    #[serde(default)]
    pub total_blocked: u64,
    #[serde(default)]
    pub category_counts: BTreeMap<String, u64>,
    #[serde(default)]
    pub recent_events: Vec<DlpAuditEvent>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DlpSummary {
    pub config: DlpConfig,
    pub total_scanned: u64,
    pub total_hits: u64,
    pub total_redacted: u64,
    pub total_local_rerouted: u64,
    pub total_blocked: u64,
    pub category_counts: BTreeMap<String, u64>,
    pub recent_events: Vec<DlpAuditEvent>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DlpScanRequest {
    pub text: String,
    #[serde(default)]
    pub target_upstream: Option<String>,
    #[serde(default)]
    pub record: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DlpScanResponse {
    pub hit: bool,
    pub local_exempt: bool,
    pub would_action: String,
    pub findings: Vec<DlpFinding>,
    pub redacted_text: String,
    pub replacement_count: usize,
}

#[derive(Debug, Clone, Default)]
pub struct DlpPayloadOutcome {
    pub findings: Vec<DlpFinding>,
    pub replacements: Vec<(String, String)>,
    pub replacement_count: usize,
    pub categories: Vec<String>,
}

impl DlpPayloadOutcome {
    pub fn has_hits(&self) -> bool {
        !self.findings.is_empty()
    }
}

struct PlaceholderTracker {
    reversible: bool,
    seq: usize,
    replacements: Vec<(String, String)>,
    value_to_placeholder: BTreeMap<String, String>,
    findings: Vec<DlpFinding>,
}

impl PlaceholderTracker {
    fn new(reversible: bool) -> Self {
        Self {
            reversible,
            seq: 0,
            replacements: Vec::new(),
            value_to_placeholder: BTreeMap::new(),
            findings: Vec::new(),
        }
    }

    fn register(&mut self, category: &str, label: &str, original: &str) -> String {
        let masked = mask_preview(category, original);
        if let Some(existing) = self
            .findings
            .iter_mut()
            .find(|f| f.category == category && f.preview_masked == masked)
        {
            existing.count += 1;
        } else {
            self.findings.push(DlpFinding {
                category: category.to_string(),
                label: label.to_string(),
                preview_masked: masked,
                count: 1,
            });
        }

        if !self.reversible {
            return format!("[REDACTED:{}]", category.to_ascii_uppercase());
        }

        if let Some(existing_ph) = self.value_to_placeholder.get(original) {
            return existing_ph.clone();
        }
        self.seq += 1;
        let ph = format!("<<DLP:{}:{}>>", category.to_ascii_uppercase(), self.seq);
        self.value_to_placeholder
            .insert(original.to_string(), ph.clone());
        self.replacements.push((ph.clone(), original.to_string()));
        ph
    }

    fn into_outcome(self) -> DlpPayloadOutcome {
        let mut categories: Vec<String> = Vec::new();
        let mut replacement_count = 0usize;
        for f in &self.findings {
            replacement_count += f.count;
            if !categories.iter().any(|c| c == &f.category) {
                categories.push(f.category.clone());
            }
        }
        DlpPayloadOutcome {
            findings: self.findings,
            replacements: self.replacements,
            replacement_count,
            categories,
        }
    }
}

fn is_token_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.' | b'+' | b'/' | b'=')
}

fn mask_preview(category: &str, raw: &str) -> String {
    if category == "private_key" {
        return "PEM-KEY****".to_string();
    }
    if category == "private_ip" {
        let parts: Vec<&str> = raw.split('.').collect();
        if parts.len() == 4 {
            return format!("{}.{}.*.*", parts[0], parts[1]);
        }
    }
    let chars: Vec<char> = raw.chars().collect();
    if chars.len() <= 6 {
        return "****".to_string();
    }
    let head: String = chars.iter().take(3).collect();
    let tail: String = chars
        .iter()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    format!("{head}****{tail}")
}

fn apply_pem_redaction(input: &str, tracker: &mut PlaceholderTracker) -> String {
    let mut out = String::with_capacity(input.len());
    let mut cursor = 0usize;
    while let Some(rel_begin) = input[cursor..].find("-----BEGIN ") {
        let begin = cursor + rel_begin;
        let rest = &input[begin..];
        let Some(header_end) = rest.find("PRIVATE KEY-----") else {
            out.push_str(&input[cursor..begin + 11]);
            cursor = begin + 11;
            continue;
        };
        let after_header = begin + header_end + "PRIVATE KEY-----".len();
        let end_pos = if let Some(end_rel) = input[after_header..].find("-----END ") {
            let after_end_kw = after_header + end_rel;
            let search_tail = &input[after_end_kw + 9..];
            if let Some(close_rel) = search_tail.find("-----") {
                after_end_kw + 9 + close_rel + 5
            } else {
                input.len()
            }
        } else {
            input.len()
        };
        out.push_str(&input[cursor..begin]);
        let secret = &input[begin..end_pos];
        let ph = tracker.register("private_key", "PEM Private Key", secret);
        out.push_str(&ph);
        cursor = end_pos;
    }
    out.push_str(&input[cursor..]);
    out
}

fn apply_api_key_redaction(input: &str, tracker: &mut PlaceholderTracker) -> String {
    let mut current = input.to_string();
    for (prefix, label) in API_KEY_PREFIXES {
        let mut rebuilt = String::with_capacity(current.len());
        let mut cursor = 0usize;
        let bytes = current.as_bytes();
        while let Some(rel) = current[cursor..].find(prefix) {
            let start = cursor + rel;
            let prev_ok = start == 0 || !bytes[start - 1].is_ascii_alphanumeric();
            let after = start + prefix.len();
            let mut end = after;
            while end < bytes.len() && is_token_byte(bytes[end]) {
                end += 1;
            }
            if prev_ok && end.saturating_sub(after) >= 8 {
                rebuilt.push_str(&current[cursor..start]);
                let raw = &current[start..end];
                let ph = tracker.register("api_key", label, raw);
                rebuilt.push_str(&ph);
                cursor = end;
            } else {
                rebuilt.push_str(&current[cursor..after]);
                cursor = after;
            }
        }
        rebuilt.push_str(&current[cursor..]);
        current = rebuilt;
    }
    current
}

fn apply_credential_url_redaction(input: &str, tracker: &mut PlaceholderTracker) -> String {
    let mut out = String::with_capacity(input.len());
    let mut cursor = 0usize;
    while let Some(rel) = input[cursor..].find("://") {
        let scheme_end = cursor + rel + 3;
        out.push_str(&input[cursor..scheme_end]);
        let rest = &input[scheme_end..];
        let boundary = rest
            .find(|c: char| c.is_whitespace() || matches!(c, '/' | '"' | '\'' | '<' | '>' | ')' | ','))
            .unwrap_or(rest.len());
        let authority = &rest[..boundary];
        if let Some(at_pos) = authority.rfind('@') {
            if authority[..at_pos].contains(':') {
                let cred_part = &authority[..at_pos];
                let ph = tracker.register("credential", "URL Credential", cred_part);
                out.push_str(&ph);
                out.push('@');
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
        .to_ascii_lowercase();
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

fn apply_bearer_and_jwt_redaction(input: &str, tracker: &mut PlaceholderTracker) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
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
            while j < bytes.len() && is_token_byte(bytes[j]) {
                j += 1;
            }
            if j.saturating_sub(tok_start) >= 10 && !input[tok_start..j].starts_with("<<DLP:") {
                out.push_str(&input[i..tok_start]);
                let ph = tracker.register("credential", "Bearer Token", &input[tok_start..j]);
                out.push_str(&ph);
                i = j;
                continue;
            }
        }

        if bytes[i..].starts_with(b"eyJ") && (i == 0 || !bytes[i - 1].is_ascii_alphanumeric()) {
            let mut j = i;
            let mut dots = 0usize;
            while j < bytes.len() && is_token_byte(bytes[j]) {
                if bytes[j] == b'.' {
                    dots += 1;
                }
                j += 1;
            }
            if dots >= 2 && j.saturating_sub(i) >= 24 {
                let ph = tracker.register("credential", "JWT Token", &input[i..j]);
                out.push_str(&ph);
                i = j;
                continue;
            }
        }

        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn apply_secret_assignment_redaction(input: &str, tracker: &mut PlaceholderTracker) -> String {
    let mut result = String::with_capacity(input.len());
    let mut cur = 0usize;
    let bytes = input.as_bytes();
    while cur < bytes.len() {
        let Some(rel_sep) = input[cur..].find(['=', ':']) else {
            result.push_str(&input[cur..]);
            break;
        };
        let sep_idx = cur + rel_sep;
        let sep_char = bytes[sep_idx] as char;

        let mut key_end = sep_idx;
        while key_end > cur && bytes[key_end - 1] == b' ' {
            key_end -= 1;
        }
        let mut key_start = key_end;
        if key_start > cur && matches!(bytes[key_start - 1], b'"' | b'\'') {
            let quote = bytes[key_start - 1] as char;
            if let Some(open_q) = input[cur..key_start - 1].rfind(quote) {
                key_start = cur + open_q;
            }
        } else {
            while key_start > cur
                && (bytes[key_start - 1].is_ascii_alphanumeric()
                    || matches!(bytes[key_start - 1], b'_' | b'-'))
            {
                key_start -= 1;
            }
        }

        let key_slice = &input[key_start..key_end];
        if !looks_like_secret_key(key_slice) || (sep_char == ':' && input[sep_idx..].starts_with("://")) {
            result.push_str(&input[cur..sep_idx + 1]);
            cur = sep_idx + 1;
            continue;
        }

        let mut val_start = sep_idx + 1;
        while val_start < bytes.len() && bytes[val_start] == b' ' {
            val_start += 1;
        }
        if val_start >= bytes.len() {
            result.push_str(&input[cur..]);
            break;
        }

        let quoted = matches!(bytes[val_start], b'"' | b'\'');
        let (inner_start, inner_end, next_cur) = if quoted {
            let quote = bytes[val_start];
            let mut k = val_start + 1;
            while k < bytes.len() && bytes[k] != quote {
                if bytes[k] == b'\\' && k + 1 < bytes.len() {
                    let next_len = input[k + 1..]
                        .chars()
                        .next()
                        .map_or(1, char::len_utf8);
                    k += 1 + next_len;
                } else {
                    k += input[k..].chars().next().map_or(1, char::len_utf8);
                }
            }
            let after_quote = if k < bytes.len() { k + 1 } else { k };
            (val_start + 1, k, after_quote)
        } else {
            let mut k = val_start;
            while k < bytes.len()
                && !bytes[k].is_ascii_whitespace()
                && !matches!(bytes[k], b'&' | b',' | b';' | b'}' | b')' | b'>')
            {
                k += 1;
            }
            (val_start, k, k)
        };

        let val_slice = &input[inner_start..inner_end];
        if val_slice.len() >= 4
            && !val_slice.starts_with("<<DLP:")
            && !val_slice.starts_with("[REDACTED:")
        {
            result.push_str(&input[cur..inner_start]);
            let ph = tracker.register("credential", "Secret Assignment", val_slice);
            result.push_str(&ph);
            if quoted && inner_end < bytes.len() {
                result.push(bytes[inner_end] as char);
            }
            cur = next_cur;
        } else {
            result.push_str(&input[cur..sep_idx + 1]);
            cur = sep_idx + 1;
        }
    }
    result
}

fn is_private_ipv4(token: &str) -> bool {
    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() != 4 {
        return false;
    }
    let parsed: Result<Vec<u8>, _> = parts.iter().map(|p| p.parse::<u8>()).collect();
    let Ok(octets) = parsed else {
        return false;
    };
    octets[0] == 10
        || (octets[0] == 192 && octets[1] == 168)
        || (octets[0] == 172 && (16..=31).contains(&octets[1]))
}

fn apply_private_ip_redaction(input: &str, tracker: &mut PlaceholderTracker) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            let start = i;
            let mut dots = 0usize;
            while i < bytes.len() && (bytes[i].is_ascii_digit() || bytes[i] == b'.') {
                if bytes[i] == b'.' {
                    dots += 1;
                }
                i += 1;
            }
            let raw = &input[start..i];
            if dots == 3 && is_private_ipv4(raw) {
                let ph = tracker.register("private_ip", "Private IPv4", raw);
                out.push_str(&ph);
            } else {
                out.push_str(raw);
            }
        } else {
            let ch = input[i..].chars().next().unwrap();
            out.push(ch);
            i += ch.len_utf8();
        }
    }
    out
}

fn is_valid_cn_id_card(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 18 {
        return false;
    }
    if !b[..17].iter().all(u8::is_ascii_digit) {
        return false;
    }
    if !(b[17].is_ascii_digit() || b[17] == b'X' || b[17] == b'x') {
        return false;
    }
    let year: u32 = s[6..10].parse().unwrap_or(0);
    let month: u32 = s[10..12].parse().unwrap_or(0);
    let day: u32 = s[12..14].parse().unwrap_or(0);
    if !(1900..=2099).contains(&year) || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return false;
    }
    let weights = [7u32, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
    let check_chars = [b'1', b'0', b'X', b'9', b'8', b'7', b'6', b'5', b'4', b'3', b'2'];
    let sum: u32 = b[..17]
        .iter()
        .zip(weights.iter())
        .map(|(ch, w)| u32::from(ch - b'0') * w)
        .sum();
    let expected = check_chars[(sum % 11) as usize];
    b[17].to_ascii_uppercase() == expected
}

fn is_valid_cn_mobile(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 11 && b[0] == b'1' && (b'3'..=b'9').contains(&b[1]) && b.iter().all(u8::is_ascii_digit)
}

fn is_valid_luhn_card(s: &str) -> bool {
    let b = s.as_bytes();
    if !(16..=19).contains(&b.len()) || !b.iter().all(u8::is_ascii_digit) {
        return false;
    }
    let mut sum = 0u32;
    let mut double = false;
    for ch in b.iter().rev() {
        let mut digit = u32::from(ch - b'0');
        if double {
            digit *= 2;
            if digit > 9 {
                digit -= 9;
            }
        }
        sum += digit;
        double = !double;
    }
    sum % 10 == 0
}

fn is_us_ssn(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 11
        && b[3] == b'-'
        && b[6] == b'-'
        && b[..3].iter().all(u8::is_ascii_digit)
        && b[4..6].iter().all(u8::is_ascii_digit)
        && b[7..].iter().all(u8::is_ascii_digit)
}

fn apply_pii_redaction(input: &str, tracker: &mut PlaceholderTracker) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            let start = i;
            // First check US SSN pattern `ddd-dd-dddd`
            if i + 11 <= bytes.len()
                && (i == 0 || !bytes[i - 1].is_ascii_alphanumeric())
                && (i + 11 == bytes.len() || !bytes[i + 11].is_ascii_alphanumeric())
                && is_us_ssn(&input[i..i + 11])
            {
                let ph = tracker.register("pii", "US SSN", &input[i..i + 11]);
                out.push_str(&ph);
                i += 11;
                continue;
            }
            while i < bytes.len() && bytes[i].is_ascii_alphanumeric() {
                i += 1;
            }
            let raw = &input[start..i];
            if is_valid_cn_id_card(raw) {
                let ph = tracker.register("pii", "National ID", raw);
                out.push_str(&ph);
            } else if is_valid_cn_mobile(raw) {
                let ph = tracker.register("pii", "Mobile Number", raw);
                out.push_str(&ph);
            } else if is_valid_luhn_card(raw) {
                let ph = tracker.register("pii", "Payment Card", raw);
                out.push_str(&ph);
            } else {
                out.push_str(raw);
            }
        } else {
            let ch = input[i..].chars().next().unwrap();
            out.push(ch);
            i += ch.len_utf8();
        }
    }
    out
}

fn is_inside_placeholder(text: &str, start_byte: usize, end_byte: usize) -> bool {
    for (open, close) in [("<<DLP:", ">>"), ("[REDACTED:", "]")] {
        let mut search_from = 0usize;
        while let Some(rel) = text[search_from..].find(open) {
            let ph_start = search_from + rel;
            let after_open = ph_start + open.len();
            if let Some(close_rel) = text[after_open..].find(close) {
                let ph_end = after_open + close_rel + close.len();
                if start_byte < ph_end && end_byte > ph_start {
                    return true;
                }
                search_from = ph_end;
            } else {
                break;
            }
        }
    }
    false
}

fn apply_custom_terms_redaction(
    input: &str,
    terms: &[String],
    tracker: &mut PlaceholderTracker,
) -> String {
    let mut out = input.to_string();
    for term in terms {
        let trimmed = term.trim();
        if trimmed.chars().count() < 2 {
            continue;
        }
        let needle_lower = trimmed.to_lowercase();
        let needle_len = needle_lower.len();
        if needle_len == 0 {
            continue;
        }

        // Build lowercase copy once per term and map every lowered byte back to the
        // exact original char's (start_byte, end_byte), handling multi-char case folding
        // (e.g. 'İ' -> "i\u{307}") safely in O(N).
        let haystack = out.as_str();
        let mut lowered = String::with_capacity(haystack.len());
        let mut byte_map: Vec<(usize, usize)> = Vec::with_capacity(haystack.len());
        for (orig_start, ch) in haystack.char_indices() {
            let orig_end = orig_start + ch.len_utf8();
            let lc = ch.to_lowercase().to_string();
            for _ in lc.bytes() {
                byte_map.push((orig_start, orig_end));
            }
            lowered.push_str(&lc);
        }

        let mut rebuilt = String::with_capacity(haystack.len());
        let mut orig_cursor = 0usize;
        let mut lower_cursor = 0usize;
        let mut changed = false;

        while lower_cursor < lowered.len() {
            let Some(rel) = lowered[lower_cursor..].find(&needle_lower) else {
                break;
            };
            let match_l_start = lower_cursor + rel;
            let match_l_end = match_l_start + needle_len;
            let orig_start = byte_map[match_l_start].0;
            let orig_end = byte_map[match_l_end - 1].1;

            // Skip partial hits that start before our already-emitted cursor.
            if orig_start < orig_cursor || orig_end <= orig_start {
                lower_cursor = match_l_start + lowered[match_l_start..].chars().next().map_or(1, char::len_utf8);
                continue;
            }
            if is_inside_placeholder(haystack, orig_start, orig_end) {
                rebuilt.push_str(&haystack[orig_cursor..orig_end]);
                orig_cursor = orig_end;
                lower_cursor = match_l_end;
                continue;
            }

            rebuilt.push_str(&haystack[orig_cursor..orig_start]);
            let ph = tracker.register("custom_term", "Custom Confidential Term", &haystack[orig_start..orig_end]);
            rebuilt.push_str(&ph);
            orig_cursor = orig_end;
            lower_cursor = match_l_end;
            changed = true;
        }
        if changed {
            rebuilt.push_str(&haystack[orig_cursor..]);
            out = rebuilt;
        }
    }
    out
}

fn sanitize_text_with_tracker(text: &str, cfg: &DlpConfig, tracker: &mut PlaceholderTracker) -> String {
    let mut out = text.to_string();
    if cfg.detect_private_keys {
        out = apply_pem_redaction(&out, tracker);
    }
    if cfg.detect_api_keys {
        out = apply_api_key_redaction(&out, tracker);
    }
    if cfg.detect_credentials_and_jwts {
        out = apply_credential_url_redaction(&out, tracker);
        out = apply_bearer_and_jwt_redaction(&out, tracker);
        out = apply_secret_assignment_redaction(&out, tracker);
    }
    if cfg.detect_private_ips {
        out = apply_private_ip_redaction(&out, tracker);
    }
    if cfg.detect_pii {
        out = apply_pii_redaction(&out, tracker);
    }
    if !cfg.custom_terms.is_empty() {
        out = apply_custom_terms_redaction(&out, &cfg.custom_terms, tracker);
    }
    out
}

pub fn scan_and_redact_text(text: &str, cfg: &DlpConfig) -> (String, DlpPayloadOutcome) {
    if !cfg.enabled || cfg.action == DlpAction::Off {
        return (text.to_string(), DlpPayloadOutcome::default());
    }
    let mut tracker = PlaceholderTracker::new(cfg.reversible_redaction);
    let redacted = sanitize_text_with_tracker(text, cfg, &mut tracker);
    (redacted, tracker.into_outcome())
}

fn sanitize_json_value(val: &mut Value, parent_key: Option<&str>, cfg: &DlpConfig, tracker: &mut PlaceholderTracker) {
    match val {
        Value::String(s) => {
            if let Some(k) = parent_key {
                if PROTOCOL_METADATA_KEYS.contains(&k) {
                    return;
                }
            }
            let updated = sanitize_text_with_tracker(s, cfg, tracker);
            if updated != *s {
                *s = updated;
            }
        }
        Value::Array(arr) => {
            for item in arr.iter_mut() {
                sanitize_json_value(item, parent_key, cfg, tracker);
            }
        }
        Value::Object(map) => {
            for (k, v) in map.iter_mut() {
                if PROTOCOL_METADATA_KEYS.contains(&k.as_str()) {
                    continue;
                }
                if matches!(
                    k.as_str(),
                    "messages"
                        | "input"
                        | "system"
                        | "systemInstruction"
                        | "contents"
                        | "prompt"
                        | "instructions"
                        | "text"
                        | "content"
                        | "parts"
                        | "tool_calls"
                        | "function"
                        | "arguments"
                        | "functionCall"
                        | "functionResponse"
                        | "args"
                        | "response"
                ) {
                    sanitize_json_value(v, Some(k.as_str()), cfg, tracker);
                }
            }
        }
        _ => {}
    }
}

pub fn sanitize_json_payload(payload: &mut Value, cfg: &DlpConfig) -> DlpPayloadOutcome {
    if !cfg.enabled || cfg.action == DlpAction::Off {
        return DlpPayloadOutcome::default();
    }
    let mut tracker = PlaceholderTracker::new(cfg.reversible_redaction);
    sanitize_json_value(payload, None, cfg, &mut tracker);
    tracker.into_outcome()
}

fn restore_in_value(val: &mut Value, replacements: &[(String, String)], count: &mut usize) {
    match val {
        Value::String(s) => {
            for (placeholder, original) in replacements {
                if s.contains(placeholder.as_str()) {
                    let occurrences = s.matches(placeholder.as_str()).count();
                    *s = s.replace(placeholder.as_str(), original.as_str());
                    *count += occurrences;
                }
            }
        }
        Value::Array(arr) => {
            for item in arr.iter_mut() {
                restore_in_value(item, replacements, count);
            }
        }
        Value::Object(map) => {
            for (k, v) in map.iter_mut() {
                if matches!(
                    k.as_str(),
                    "choices"
                        | "message"
                        | "delta"
                        | "content"
                        | "output"
                        | "output_text"
                        | "candidates"
                        | "parts"
                        | "text"
                        | "tool_calls"
                        | "function"
                        | "arguments"
                        | "input"
                        | "functionCall"
                        | "args"
                ) {
                    restore_in_value(v, replacements, count);
                }
            }
        }
        _ => {}
    }
}

pub fn restore_json_placeholders(payload: &mut Value, replacements: &[(String, String)]) -> usize {
    if replacements.is_empty() {
        return 0;
    }
    let mut count = 0usize;
    restore_in_value(payload, replacements, &mut count);
    count
}

pub fn is_local_upstream_url(url: &str) -> bool {
    let trimmed = url.trim();
    let Some(scheme_sep) = trimmed.find("://") else {
        return false;
    };
    let rest = &trimmed[scheme_sep + 3..];
    let authority_end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let authority = &rest[..authority_end];
    let host_port = authority
        .rsplit_once('@')
        .map_or(authority, |(_, hp)| hp);
    if host_port.is_empty() {
        return false;
    }

    if let Some(after_open) = host_port.strip_prefix('[') {
        let Some((ipv6_raw, tail)) = after_open.split_once(']') else {
            return false;
        };
        if !tail.is_empty() {
            let Some(port) = tail.strip_prefix(':') else {
                return false;
            };
            if port.is_empty() || !port.bytes().all(|b| b.is_ascii_digit()) {
                return false;
            }
        }
        let ipv6 = ipv6_raw.to_ascii_lowercase();
        return ipv6 == "::1" || ipv6 == "0:0:0:0:0:0:0:1";
    }

    let host = match host_port.split_once(':') {
        Some((h, port)) => {
            if port.is_empty() || !port.bytes().all(|b| b.is_ascii_digit()) {
                return false;
            }
            h
        }
        None => host_port,
    }
    .to_ascii_lowercase();
    if host == "localhost" || host == "127.0.0.1" || host == "0.0.0.0" {
        return true;
    }
    let octets: Vec<&str> = host.split('.').collect();
    if octets.len() == 4 && octets[0] == "127" {
        return octets.iter().all(|o| o.parse::<u8>().is_ok());
    }
    false
}

#[derive(Debug, Clone)]
pub struct DlpStore {
    path: PathBuf,
    ledger: Arc<RwLock<DlpLedger>>,
}

impl Default for DlpStore {
    fn default() -> Self {
        Self::new(default_dlp_path())
    }
}

impl DlpStore {
    pub fn new(path: PathBuf) -> Self {
        let ledger = load_dlp_ledger(&path).unwrap_or_default();
        Self {
            path,
            ledger: Arc::new(RwLock::new(ledger)),
        }
    }

    pub fn config(&self) -> DlpConfig {
        self.ledger.read().config.clone()
    }

    pub fn update_config(&self, mut next: DlpConfig) -> DlpConfig {
        let mut seen = Vec::new();
        let mut deduped = Vec::new();
        for term in next.custom_terms {
            let trimmed = term.trim().to_string();
            if trimmed.chars().count() < 2 {
                continue;
            }
            let key = trimmed.to_lowercase();
            if !seen.contains(&key) {
                seen.push(key);
                deduped.push(trimmed);
            }
        }
        next.custom_terms = deduped;
        {
            let mut guard = self.ledger.write();
            guard.config = next.clone();
            let _ = persist_dlp_ledger(&self.path, &guard);
        }
        next
    }

    pub fn summary(&self) -> DlpSummary {
        let guard = self.ledger.read();
        DlpSummary {
            config: guard.config.clone(),
            total_scanned: guard.total_scanned,
            total_hits: guard.total_hits,
            total_redacted: guard.total_redacted,
            total_local_rerouted: guard.total_local_rerouted,
            total_blocked: guard.total_blocked,
            category_counts: guard.category_counts.clone(),
            recent_events: guard.recent_events.clone(),
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn record_event(
        &self,
        endpoint: &str,
        model: &str,
        target_upstream: &str,
        action_taken: &str,
        categories: &[String],
        findings_count: usize,
        restored_in_response: bool,
        local_rerouted: bool,
    ) -> Option<String> {
        let mut guard = self.ledger.write();
        guard.total_scanned += 1;
        let mut created_id = None;
        if findings_count > 0 {
            guard.total_hits += 1;
            match action_taken {
                "redacted" | "redacted_fallback" => guard.total_redacted += 1,
                "routed_local" => guard.total_local_rerouted += 1,
                "blocked" | "blocked_no_local" => guard.total_blocked += 1,
                _ => {}
            }
            for cat in categories {
                *guard.category_counts.entry(cat.clone()).or_insert(0) += 1;
            }
            let event_id = Uuid::new_v4().to_string();
            created_id = Some(event_id.clone());
            guard.recent_events.insert(
                0,
                DlpAuditEvent {
                    id: event_id,
                    timestamp_ms: current_unix_ms(),
                    endpoint: endpoint.to_string(),
                    model: model.to_string(),
                    target_upstream: sanitize_upstream_display(target_upstream),
                    action_taken: action_taken.to_string(),
                    findings_count,
                    categories: categories.to_vec(),
                    restored_in_response,
                    local_rerouted,
                },
            );
            if guard.recent_events.len() > MAX_AUDIT_EVENTS {
                guard.recent_events.truncate(MAX_AUDIT_EVENTS);
            }
        }
        let _ = persist_dlp_ledger(&self.path, &guard);
        created_id
    }

    pub fn mark_event_restored(&self, event_id: &str) {
        let mut guard = self.ledger.write();
        if let Some(ev) = guard.recent_events.iter_mut().find(|e| e.id == event_id) {
            ev.restored_in_response = true;
            let _ = persist_dlp_ledger(&self.path, &guard);
        }
    }

    pub fn reset_ledger(&self) -> DlpSummary {
        {
            let mut guard = self.ledger.write();
            let preserved = guard.config.clone();
            *guard = DlpLedger {
                config: preserved,
                ..DlpLedger::default()
            };
            let _ = persist_dlp_ledger(&self.path, &guard);
        }
        self.summary()
    }
}

fn sanitize_upstream_display(url: &str) -> String {
    if let Some(idx) = url.find("://") {
        let scheme = &url[..idx + 3];
        let rest = &url[idx + 3..];
        let end = rest.find('/').unwrap_or(rest.len());
        let host = &rest[..end];
        if let Some(at) = host.rfind('@') {
            return format!("{scheme}***@{}", &host[at + 1..]);
        }
        return format!("{scheme}{host}");
    }
    url.chars().take(64).collect()
}

pub fn default_dlp_path() -> PathBuf {
    let base = std::env::var("MATEONE_DATA_DIR")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            let home = std::env::var("HOME")
                .or_else(|_| std::env::var("USERPROFILE"))
                .unwrap_or_else(|_| ".".to_string());
            PathBuf::from(home).join(".mateone")
        });
    base.join("dlp-policy.json")
}

fn load_dlp_ledger(path: &PathBuf) -> Option<DlpLedger> {
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

fn persist_dlp_ledger(path: &PathBuf, ledger: &DlpLedger) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("json.tmp");
    let body = serde_json::to_string_pretty(ledger).unwrap_or_else(|_| "{}".to_string());
    fs::write(&tmp, body)?;
    fs::rename(&tmp, path)?;
    Ok(())
}

fn current_unix_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn detects_all_categories_and_reversibly_restores() {
        let cfg = DlpConfig {
            custom_terms: vec!["Project-Nebula".to_string(), "机密代号蓝鲸".to_string()],
            ..Default::default()
        };

        let pem = concat!(
            "-----BEGIN ",
            "PRIVATE KEY-----\nMIIEvQIBADANBg\n-----END ",
            "PRIVATE KEY-----"
        );
        let api_key = concat!("sk-", "ant-", "api03-demo9876543210");
        let db_url = "postgres://admin:SuperSecretPass9@10.20.30.40:5432/prod";
        let mobile = "13800138000";
        let id_card = "11010519491231002X";
        let input = format!(
            "key={api_key} pem={pem} db={db_url} tel={mobile} id={id_card} codename=project-nebula 内部=机密代号蓝鲸"
        );

        let (redacted, outcome) = scan_and_redact_text(&input, &cfg);
        assert!(outcome.has_hits());
        assert!(!redacted.contains(api_key));
        assert!(!redacted.contains("SuperSecretPass9"));
        assert!(!redacted.contains("10.20.30.40"));
        assert!(!redacted.contains(mobile));
        assert!(!redacted.contains(id_card));
        assert!(!redacted.contains("project-nebula"));
        assert!(!redacted.contains("机密代号蓝鲸"));
        assert!(outcome.categories.contains(&"private_key".to_string()));
        assert!(outcome.categories.contains(&"api_key".to_string()));
        assert!(outcome.categories.contains(&"credential".to_string()));
        assert!(outcome.categories.contains(&"private_ip".to_string()));
        assert!(outcome.categories.contains(&"pii".to_string()));
        assert!(outcome.categories.contains(&"custom_term".to_string()));

        let mut resp = json!({
            "choices": [{
                "message": {
                    "role": "assistant",
                    "content": format!("echo {}", redacted)
                }
            }]
        });
        let restored = restore_json_placeholders(&mut resp, &outcome.replacements);
        assert!(restored >= 6);
        let content = resp["choices"][0]["message"]["content"].as_str().unwrap();
        assert!(content.contains(api_key));
        assert!(content.contains("10.20.30.40"));
        assert!(content.contains("机密代号蓝鲸"));
    }

    #[test]
    fn irreversible_mode_uses_static_markers_and_preserves_metadata() {
        let cfg = DlpConfig {
            reversible_redaction: false,
            ..Default::default()
        };
        let fake_key = concat!("sk-", "proj-", "demo1234567890ab");
        let mut payload = json!({
            "model": "gpt-6.3-astra",
            "messages": [
                { "role": "user", "content": format!("Check {fake_key} on 192.168.10.22") }
            ]
        });
        let outcome = sanitize_json_payload(&mut payload, &cfg);
        assert!(outcome.has_hits());
        assert_eq!(payload["model"], "gpt-6.3-astra");
        assert_eq!(payload["messages"][0]["role"], "user");
        let content = payload["messages"][0]["content"].as_str().unwrap();
        assert!(content.contains("[REDACTED:API_KEY]"));
        assert!(content.contains("[REDACTED:PRIVATE_IP]"));
        assert!(outcome.replacements.is_empty());
    }

    #[test]
    fn store_persists_policy_and_audit_counts() {
        let dir = std::env::temp_dir().join(format!("mateone-dlp-{}", Uuid::new_v4()));
        let path = dir.join("dlp-policy.json");
        let store = DlpStore::new(path.clone());
        let mut cfg = store.config();
        cfg.action = DlpAction::Block;
        cfg.custom_terms = vec!["Alpha".to_string(), "alpha".to_string(), "Beta".to_string()];
        let saved = store.update_config(cfg);
        assert_eq!(saved.custom_terms.len(), 2);

        store.record_event(
            "/v1/chat/completions",
            "claude-opus-5-5",
            "https://api.openai.com/v1/chat/completions",
            "blocked",
            &["api_key".to_string()],
            1,
            false,
            false,
        );
        let reloaded = DlpStore::new(path);
        let summary = reloaded.summary();
        assert_eq!(summary.config.action, DlpAction::Block);
        assert_eq!(summary.total_scanned, 1);
        assert_eq!(summary.total_hits, 1);
        assert_eq!(summary.total_blocked, 1);
        assert_eq!(summary.recent_events.len(), 1);
        assert!(is_local_upstream_url("http://127.0.0.1:11434/v1/chat/completions"));
        assert!(!is_local_upstream_url("https://api.anthropic.com/v1/messages"));
    }

    #[test]
    fn guards_placeholders_against_custom_term_collision_and_handles_cjk_escape() {
        let cfg = DlpConfig {
            custom_terms: vec!["DLP".to_string(), "API_KEY".to_string(), "Alpha".to_string()],
            ..Default::default()
        };
        let fake_key = concat!("sk-", "ant-", "collidetest987654");
        let input = format!("password=\"foo\\你bar\" key={fake_key} project=alpha");
        let (redacted, outcome) = scan_and_redact_text(&input, &cfg);
        assert!(redacted.contains("<<DLP:API_KEY:"));
        assert!(redacted.contains("<<DLP:CUSTOM_TERM:"));
        let mut resp = json!({
            "choices": [{ "message": { "content": redacted } }]
        });
        restore_json_placeholders(&mut resp, &outcome.replacements);
        let content = resp["choices"][0]["message"]["content"].as_str().unwrap();
        assert!(content.contains(fake_key));
        assert!(content.contains("foo\\你bar"));
        assert!(content.contains("alpha"));
    }

    #[test]
    fn rejects_ssrf_and_host_spoofs_in_is_local_upstream_url() {
        assert!(is_local_upstream_url("http://127.0.0.1:11434/v1/chat/completions"));
        assert!(is_local_upstream_url("http://127.0.0.42:8080/v1"));
        assert!(is_local_upstream_url("http://user:pass@127.0.0.1:11434/v1"));
        assert!(is_local_upstream_url("http://[::1]:11434/v1"));
        assert!(is_local_upstream_url("http://localhost:1234/v1"));

        assert!(!is_local_upstream_url("https://localhost.evil.com/v1"));
        assert!(!is_local_upstream_url("https://127.0.0.1.attacker.io/v1"));
        assert!(!is_local_upstream_url("https://evil.com:11434/v1"));
        assert!(!is_local_upstream_url("https://evil.com/path?x=://127.0.0.1"));
        assert!(!is_local_upstream_url("https://[::1].evil.com/v1"));
    }

    #[test]
    fn sanitizes_and_restores_tool_call_arguments_and_unicode_case_fold() {
        let cfg = DlpConfig {
            custom_terms: vec!["Project-İzmir".to_string()],
            ..Default::default()
        };
        let fake_key = concat!("sk-", "proj-", "toolcallsecret1234");
        let mut payload = json!({
            "model": "gpt-6.3-astra",
            "messages": [{
                "role": "assistant",
                "tool_calls": [{
                    "id": "call_1",
                    "type": "function",
                    "function": {
                        "name": "deploy",
                        "arguments": format!("{{\"token\":\"{fake_key}\",\"codename\":\"Project-İzmir\",\"note\":\"机密\"}}")
                    }
                }]
            }]
        });
        let outcome = sanitize_json_payload(&mut payload, &cfg);
        assert!(outcome.has_hits());
        let args_after = payload["messages"][0]["tool_calls"][0]["function"]["arguments"]
            .as_str()
            .unwrap();
        assert!(!args_after.contains(fake_key));
        assert!(!args_after.contains("Project-İzmir"));
        assert_eq!(payload["messages"][0]["tool_calls"][0]["function"]["name"], "deploy");

        let mut resp = json!({
            "choices": [{
                "message": {
                    "role": "assistant",
                    "tool_calls": [{
                        "function": { "name": "deploy", "arguments": args_after }
                    }]
                }
            }]
        });
        let restored = restore_json_placeholders(&mut resp, &outcome.replacements);
        assert!(restored >= 2);
        let restored_args = resp["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"]
            .as_str()
            .unwrap();
        assert!(restored_args.contains(fake_key));
        assert!(restored_args.contains("Project-İzmir"));
    }
}
