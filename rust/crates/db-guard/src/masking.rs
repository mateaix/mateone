use std::collections::BTreeSet;
use std::sync::OnceLock;

use mateone_db_core::QueryResult;
use regex::Regex;
use serde_json::Value;

const SENSITIVE_COL_TOKENS: &[&str] = &[
    "password",
    "passwd",
    "pwd",
    "secret",
    "api_key",
    "apikey",
    "api_token",
    "access_token",
    "refresh_token",
    "auth_token",
    "bearer_token",
    "session_token",
    "private_key",
    "id_card",
    "idcard",
    "ssn",
    "bank_card",
    "credit_card",
    "cvv",
    "phone",
    "mobile",
    "cellphone",
];

pub fn is_sensitive_column(col_name: &str) -> bool {
    let lower = col_name.trim().to_ascii_lowercase();
    SENSITIVE_COL_TOKENS
        .iter()
        .any(|tok| lower == *tok || lower.contains(tok))
}

fn secret_value_patterns() -> &'static Vec<(&'static str, Regex)> {
    static PATTERNS: OnceLock<Vec<(&'static str, Regex)>> = OnceLock::new();
    PATTERNS.get_or_init(|| {
        let specs = [
            ("private_key", r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----"),
            ("bcrypt_hash", r"^\$2[aby]\$\d{2}\$.{20,}"),
            ("argon2_hash", r"^\$argon2(i|d|id)\$"),
            ("openai_style_key", r"\bsk-[A-Za-z0-9_-]{20,}\b"),
            ("github_pat", r"\bgh[pousr]_[A-Za-z0-9]{20,}\b"),
            ("aws_access_key", r"\bAKIA[0-9A-Z]{16}\b"),
            (
                "jwt",
                r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b",
            ),
            ("cn_mobile", r"^1[3-9]\d{9}$"),
            (
                "cn_id_card",
                r"^[1-9]\d{5}(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{3}[\dXx]$",
            ),
        ];
        specs
            .into_iter()
            .filter_map(|(name, pat)| Regex::new(pat).ok().map(|re| (name, re)))
            .collect()
    })
}

pub fn matches_sensitive_value(text: &str) -> Option<&'static str> {
    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed.len() < 11 {
        return None;
    }
    for (label, re) in secret_value_patterns() {
        if re.is_match(trimmed) {
            return Some(*label);
        }
    }
    None
}

/// Backwards-compatible wrapper running column-name + value-pattern masking.
pub fn mask_query_result(result: &mut QueryResult) {
    mask_query_result_with_indices(result, &[], true);
}

/// 3-layer anti-bypass masking:
/// 1) Output column name matching
/// 2) AST-derived `forced_sensitive_indices` (catches `SELECT phone AS a`, `SUBSTR(api_key,1,20)`)
/// 3) Optional value-pattern scanning for secrets, hashes, tokens, mobile numbers & ID cards
pub fn mask_query_result_with_indices(
    result: &mut QueryResult,
    forced_sensitive_indices: &[usize],
    scan_values: bool,
) {
    let mut forced_set: BTreeSet<usize> = result
        .columns
        .iter()
        .enumerate()
        .filter_map(|(idx, col)| is_sensitive_column(col).then_some(idx))
        .collect();
    for &idx in forced_sensitive_indices {
        if idx < result.columns.len() {
            forced_set.insert(idx);
        }
    }

    let mut masked_col_indices: BTreeSet<usize> = forced_set.clone();

    for row in &mut result.rows {
        for (idx, cell) in row.iter_mut().enumerate() {
            if matches!(cell, Value::Null) {
                continue;
            }
            if forced_set.contains(&idx) {
                *cell = Value::String(mask_value(cell));
                continue;
            }
            if scan_values {
                if mask_json_value(cell, scan_values) {
                    masked_col_indices.insert(idx);
                }
            }
        }
    }

    if !masked_col_indices.is_empty() {
        result.masked_columns = masked_col_indices
            .into_iter()
            .filter_map(|idx| result.columns.get(idx).cloned())
            .collect();
    }
}

fn is_field_name_like(val: &Value) -> Option<&str> {
    let s = val.as_str()?;
    if s.is_empty() || s.len() > 64 || s.chars().any(char::is_whitespace) {
        return None;
    }
    Some(s)
}

fn mask_json_value(val: &mut Value, scan_values: bool) -> bool {
    match val {
        Value::String(ref s) => {
            if scan_values {
                if let Some(kind) = matches_sensitive_value(s) {
                    *val = Value::String(mask_by_kind(s, kind));
                    return true;
                }
            }
            false
        }
        Value::Object(map) => {
            let mut changed = false;
            for (k, v) in map.iter_mut() {
                if is_sensitive_column(k) && !v.is_null() {
                    *v = Value::String(mask_value(v));
                    changed = true;
                } else {
                    changed |= mask_json_value(v, scan_values);
                }
            }
            changed
        }
        Value::Array(arr) => {
            let mut changed = false;
            let is_kv_pairs = arr.len() >= 2
                && arr.len() % 2 == 0
                && (0..arr.len())
                    .step_by(2)
                    .all(|i| is_field_name_like(&arr[i]).is_some());
            if is_kv_pairs {
                for i in (0..arr.len()).step_by(2) {
                    let should_mask = arr[i]
                        .as_str()
                        .is_some_and(is_sensitive_column)
                        && !arr[i + 1].is_null();
                    if should_mask {
                        arr[i + 1] = Value::String(mask_value(&arr[i + 1]));
                        changed = true;
                    }
                }
            }
            for item in arr.iter_mut() {
                changed |= mask_json_value(item, scan_values);
            }
            changed
        }
        _ => false,
    }
}

fn mask_by_kind(s: &str, kind: &str) -> String {
    let chars: Vec<char> = s.trim().chars().collect();
    match kind {
        "cn_mobile" if chars.len() == 11 => {
            let p: String = chars[..3].iter().collect();
            let q: String = chars[7..].iter().collect();
            format!("{p}****{q}")
        }
        "cn_id_card" if chars.len() == 18 => {
            let p: String = chars[..4].iter().collect();
            let q: String = chars[14..].iter().collect();
            format!("{p}**********{q}")
        }
        "private_key" => "[REDACTED PRIVATE KEY]".into(),
        "jwt" => "eyJ***[REDACTED JWT]".into(),
        _ => {
            if chars.len() <= 4 {
                "****".into()
            } else {
                format!("{}***", chars[..3].iter().collect::<String>())
            }
        }
    }
}

fn mask_value(val: &Value) -> String {
    match val {
        Value::String(s) => {
            let chars: Vec<char> = s.chars().collect();
            if chars.len() <= 4 {
                "****".into()
            } else if chars.len() >= 11 && chars.iter().all(|c| c.is_ascii_digit()) {
                let prefix: String = chars[..3].iter().collect();
                let suffix: String = chars[chars.len() - 4..].iter().collect();
                format!("{prefix}****{suffix}")
            } else {
                format!("{}***", chars[..2].iter().collect::<String>())
            }
        }
        _ => "****".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn masks_api_token_column_and_keeps_email() {
        let mut res = QueryResult {
            columns: vec!["email".into(), "api_token".into()],
            column_types: vec!["VARCHAR".into(), "VARCHAR".into()],
            rows: vec![vec![json!("alice@example.com"), json!("tok_secret_a1")]],
            row_count: 1,
            affected_rows: None,
            elapsed_ms: 1,
            truncated: false,
            limit_injected: false,
            masked_columns: Vec::new(),
            executed_sql: "SELECT email, api_token FROM users".into(),
        };
        mask_query_result(&mut res);
        assert_eq!(res.masked_columns, vec!["api_token"]);
        assert_eq!(res.rows[0][0], json!("alice@example.com"));
        assert_eq!(res.rows[0][1], json!("to***"));
    }

    #[test]
    fn masks_redis_hgetall_array_fields_and_values() {
        let mut res = QueryResult {
            columns: vec!["command".into(), "result".into()],
            column_types: vec!["TEXT".into(), "JSON".into()],
            rows: vec![vec![
                json!("HGETALL"),
                json!([
                    "name",
                    "Alice",
                    "phone",
                    "13800138000",
                    "api_token",
                    "tok_secret_r1"
                ]),
            ]],
            row_count: 1,
            affected_rows: None,
            elapsed_ms: 1,
            truncated: false,
            limit_injected: false,
            masked_columns: Vec::new(),
            executed_sql: "HGETALL user:1001".into(),
        };
        mask_query_result(&mut res);
        assert_eq!(res.masked_columns, vec!["result"]);
        let arr = res.rows[0][1].as_array().unwrap();
        assert_eq!(arr[0], json!("name"));
        assert_eq!(arr[1], json!("Alice"));
        assert_eq!(arr[3], json!("138****8000"));
        assert_eq!(arr[5], json!("to***"));
    }

    #[test]
    fn masks_nested_json_object_sensitive_keys() {
        let mut res = QueryResult {
            columns: vec!["payload".into()],
            column_types: vec!["JSON".into()],
            rows: vec![vec![json!({"meta": {"access_token": "secret_val_999", "ok": true}})]],
            row_count: 1,
            affected_rows: None,
            elapsed_ms: 1,
            truncated: false,
            limit_injected: false,
            masked_columns: Vec::new(),
            executed_sql: "SELECT payload FROM events".into(),
        };
        mask_query_result(&mut res);
        assert_eq!(res.masked_columns, vec!["payload"]);
        assert_eq!(res.rows[0][0]["meta"]["access_token"], json!("se***"));
        assert_eq!(res.rows[0][0]["meta"]["ok"], json!(true));
    }
}
