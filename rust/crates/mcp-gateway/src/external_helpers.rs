use std::collections::BTreeMap;
use std::path::PathBuf;

use reqwest::header::{HeaderMap, HeaderName, HeaderValue, AUTHORIZATION};
use serde_json::{json, Value};

use crate::jsonrpc::{McpContentBlock, McpToolCallResult, McpToolDefinition};

pub(crate) fn resolve_sse_endpoint(base_url: &str, relative: &str) -> String {
    if relative.starts_with("http://") || relative.starts_with("https://") {
        return relative.to_string();
    }
    let Some((scheme, rest)) = base_url.split_once("://") else {
        return relative.to_string();
    };
    let origin = rest.split('/').next().unwrap_or(rest);
    if relative.starts_with('/') {
        format!("{scheme}://{origin}{relative}")
    } else {
        let trimmed = base_url.split('?').next().unwrap_or(base_url);
        let dir = trimmed.rsplit_once('/').map(|(d, _)| d).unwrap_or(trimmed);
        format!("{dir}/{relative}")
    }
}

pub(crate) fn normalize_transport(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "streamable_http" | "streamable-http" | "http" => "streamable_http",
        "sse" => "sse",
        _ => "stdio",
    }
}

pub(crate) fn extract_rpc_result(val: &Value) -> Result<Value, String> {
    if let Some(err) = val.get("error") {
        let code = err.get("code").and_then(Value::as_i64).unwrap_or(-1);
        let msg = err
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("MCP JSON-RPC error");
        return Err(format!("MCP error ({code}): {msg}"));
    }
    Ok(val.get("result").cloned().unwrap_or(Value::Null))
}

pub(crate) fn parse_tools_list(result: &Value, server_id: &str) -> Vec<McpToolDefinition> {
    let Some(arr) = result.get("tools").and_then(Value::as_array) else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|item| {
            let name = item.get("name")?.as_str()?.trim();
            if name.is_empty() {
                return None;
            }
            let description = item
                .get("description")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let input_schema = item
                .get("inputSchema")
                .or_else(|| item.get("input_schema"))
                .cloned()
                .unwrap_or_else(|| json!({ "type": "object" }));
            Some(McpToolDefinition {
                name: name.to_string(),
                description,
                input_schema,
                server_id: Some(server_id.to_string()),
            })
        })
        .collect()
}

pub(crate) fn parse_tool_call_result(raw: Value) -> McpToolCallResult {
    let is_error = raw
        .get("isError")
        .or_else(|| raw.get("is_error"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let content = raw
        .get("content")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|b| {
                    let kind = b.get("type").and_then(Value::as_str).unwrap_or("text");
                    let text = if let Some(t) = b.get("text").and_then(Value::as_str) {
                        t.to_string()
                    } else {
                        serde_json::to_string(b).unwrap_or_default()
                    };
                    Some(McpContentBlock {
                        kind: kind.to_string(),
                        text,
                    })
                })
                .collect::<Vec<_>>()
        })
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| {
            vec![McpContentBlock {
                kind: "text".to_string(),
                text: serde_json::to_string(&raw).unwrap_or_default(),
            }]
        });
    let structured_content = raw
        .get("structuredContent")
        .or_else(|| raw.get("structured_content"))
        .cloned();
    McpToolCallResult {
        content,
        is_error,
        structured_content,
    }
}

pub fn slugify_server_name(name: &str) -> String {
    let mut out = String::new();
    let mut prev_underscore = false;
    for ch in name.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_underscore = false;
        } else if !prev_underscore && !out.is_empty() {
            out.push('_');
            prev_underscore = true;
        }
        if out.len() >= 32 {
            break;
        }
    }
    let trimmed = out.trim_matches('_');
    if trimmed.is_empty() {
        "mcp".to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn qualified_tool_name(server_slug: &str, tool_name: &str) -> String {
    let prefix = format!("{server_slug}__");
    if tool_name.starts_with(&prefix) {
        tool_name.to_string()
    } else {
        format!("{prefix}{tool_name}")
    }
}

pub fn is_self_gateway_endpoint(endpoint: &str) -> bool {
    let lower = endpoint.trim().to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        return false;
    }
    let rest = lower
        .strip_prefix("http://")
        .or_else(|| lower.strip_prefix("https://"))
        .unwrap_or("");
    let auth = rest.split('/').next().unwrap_or("");
    if auth.is_empty() {
        return false;
    }
    let (host, port) = if let Some(tail) = auth.strip_prefix("[::1]") {
        ("[::1]", tail.strip_prefix(':'))
    } else if let Some((h, p)) = auth.split_once(':') {
        (h, Some(p))
    } else {
        (auth, None)
    };
    let is_loopback = host == "127.0.0.1" || host == "localhost" || host == "[::1]";
    if !is_loopback {
        return false;
    }
    let self_port = std::env::var("MATEONE_MCP_ADDR")
        .ok()
        .and_then(|a| a.rsplit_once(':').map(|(_, p)| p.trim().to_string()))
        .filter(|p| !p.is_empty())
        .unwrap_or_else(|| "8084".to_string());
    if port == Some(self_port.as_str()) {
        return true;
    }
    if let Ok(gw_url) = std::env::var("MATEONE_MCP_GATEWAY_URL") {
        let gw_trim = gw_url.trim().trim_end_matches('/').to_ascii_lowercase();
        let lower_trim = lower.trim_end_matches('/');
        if !gw_trim.is_empty() && lower_trim == gw_trim {
            return true;
        }
    }
    false
}

pub fn parse_command_line(raw: &str) -> Result<(String, Vec<String>), String> {
    let mut parts = Vec::new();
    let mut current = String::new();
    let mut in_single = false;
    let mut in_double = false;
    let mut escaped = false;
    let mut token_started = false;

    for ch in raw.chars() {
        if escaped {
            current.push(ch);
            escaped = false;
            token_started = true;
            continue;
        }
        if in_single {
            if ch == '\'' {
                in_single = false;
            } else {
                current.push(ch);
            }
            continue;
        }
        if in_double {
            match ch {
                '"' => in_double = false,
                '\\' => escaped = true,
                _ => current.push(ch),
            }
            continue;
        }
        match ch {
            '\\' => {
                escaped = true;
                token_started = true;
            }
            '\'' => {
                in_single = true;
                token_started = true;
            }
            '"' => {
                in_double = true;
                token_started = true;
            }
            c if c.is_whitespace() => {
                if token_started {
                    parts.push(std::mem::take(&mut current));
                    token_started = false;
                }
            }
            c => {
                current.push(c);
                token_started = true;
            }
        }
    }
    if in_single || in_double {
        return Err("Unclosed quote in MCP command".into());
    }
    if escaped {
        current.push('\\');
    }
    if token_started {
        parts.push(current);
    }
    if parts.is_empty() {
        return Err("MCP command is empty".into());
    }
    let program = parts.remove(0);
    Ok((program, parts))
}

pub fn build_http_headers(env: &BTreeMap<String, String>) -> HeaderMap {
    let mut map = HeaderMap::new();
    let has_explicit_auth = env.keys().any(|k| k.eq_ignore_ascii_case("authorization"));
    for (k, v) in env {
        let val = v.trim();
        if val.is_empty() {
            continue;
        }
        let upper = k.trim().to_ascii_uppercase();
        if !has_explicit_auth
            && matches!(upper.as_str(), "BEARER_TOKEN" | "TOKEN" | "API_TOKEN")
        {
            let formatted = if val.to_ascii_lowercase().starts_with("bearer ") {
                val.to_string()
            } else {
                format!("Bearer {val}")
            };
            if let Ok(hv) = HeaderValue::from_str(&formatted) {
                map.insert(AUTHORIZATION, hv);
            }
            continue;
        }
        if let (Ok(hn), Ok(hv)) = (
            HeaderName::from_bytes(k.trim().as_bytes()),
            HeaderValue::from_str(val),
        ) {
            map.insert(hn, hv);
        }
    }
    map
}

pub fn parse_mcp_http_body(content_type: &str, body: &str) -> Result<Value, String> {
    let trimmed = body.trim();
    if content_type.to_ascii_lowercase().contains("text/event-stream")
        || trimmed.starts_with("event:")
        || trimmed.starts_with("data:")
    {
        for line in trimmed.lines() {
            let l = line.trim();
            if let Some(data) = l.strip_prefix("data:") {
                let payload = data.trim();
                if payload.starts_with('{') {
                    if let Ok(val) = serde_json::from_str::<Value>(payload) {
                        if val.get("result").is_some() || val.get("error").is_some() {
                            return Ok(val);
                        }
                    }
                }
            }
        }
        return Err("No JSON-RPC response found in SSE body".into());
    }
    serde_json::from_str::<Value>(trimmed).map_err(|e| format!("Invalid MCP JSON response: {e}"))
}

pub fn classify_mcp_error(raw: &str, endpoint_or_cmd: &str) -> String {
    let lower = raw.to_ascii_lowercase();
    let cmd_lower = endpoint_or_cmd.trim().to_ascii_lowercase();
    if lower.contains("no such file or directory")
        || lower.contains("os error 2")
        || lower.contains("not found")
    {
        if cmd_lower.starts_with("npx ") || cmd_lower == "npx" || cmd_lower.starts_with("node ") {
            return format!("Missing runtime (npx/node). Install Node.js first. ({raw})");
        }
        if cmd_lower.starts_with("uvx ") || cmd_lower.starts_with("python") {
            return format!("Missing runtime (uvx/python). Install uv or Python first. ({raw})");
        }
    }
    if lower.contains("401") || lower.contains("403") || lower.contains("unauthorized") {
        return format!("Authentication failed (401/403). Check your token or headers. ({raw})");
    }
    if lower.contains("timed out") || lower.contains("timeout") {
        return format!("Connection timed out. Check network, proxy, or server startup. ({raw})");
    }
    if lower.contains("connection refused") {
        return format!("Connection refused. Verify the MCP server is running and reachable. ({raw})");
    }
    raw.to_string()
}

pub(crate) fn build_safe_stdio_env(extra: &BTreeMap<String, String>) -> BTreeMap<String, String> {
    let mut env = BTreeMap::new();
    for key in [
        "HOME",
        "USER",
        "LOGNAME",
        "SHELL",
        "LANG",
        "LC_ALL",
        "TMPDIR",
        "TEMP",
        "TMP",
        "XDG_CONFIG_HOME",
        "XDG_DATA_HOME",
        "XDG_CACHE_HOME",
        "SSL_CERT_FILE",
        "NODE_EXTRA_CA_CERTS",
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "ALL_PROXY",
        "NO_PROXY",
        "http_proxy",
        "https_proxy",
        "all_proxy",
        "no_proxy",
    ] {
        if let Ok(val) = std::env::var(key) {
            env.insert(key.to_string(), val);
        }
    }
    let home = std::env::var("HOME").unwrap_or_default();
    let mut path_parts: Vec<String> = std::env::var("PATH")
        .unwrap_or_default()
        .split(':')
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();
    for candidate in [
        "/opt/homebrew/bin".to_string(),
        "/usr/local/bin".to_string(),
        format!("{home}/.local/bin"),
        format!("{home}/.cargo/bin"),
    ] {
        if !candidate.is_empty() && !path_parts.iter().any(|p| p == &candidate) {
            path_parts.push(candidate);
        }
    }
    env.insert("PATH".to_string(), path_parts.join(":"));
    for (k, v) in extra {
        env.insert(k.clone(), v.clone());
    }
    env
}

pub(crate) fn parse_env_json_str(raw: Option<&str>) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    let Some(s) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return out;
    };
    let Ok(val) = serde_json::from_str::<Value>(s) else {
        return out;
    };
    if let Some(obj) = val.as_object() {
        for (k, v) in obj {
            let text = match v {
                Value::String(st) => st.clone(),
                other => other.to_string(),
            };
            out.insert(k.clone(), text);
        }
    }
    out
}

pub(crate) fn default_local_workspace_path() -> Option<PathBuf> {
    if let Ok(dir) = std::env::var("MATEONE_DATA_DIR") {
        let t = dir.trim();
        if !t.is_empty() {
            return Some(PathBuf::from(t).join("local-workspace.json"));
        }
    }
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .ok()?;
    Some(PathBuf::from(home).join(".mateone").join("local-workspace.json"))
}
