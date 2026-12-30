use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::Duration;

use mateone_core::http_security::configured_local_token;
use serde_json::{json, Value};

#[derive(Debug, Clone)]
pub struct LocalMcpGatewayTarget {
    pub url: String,
    pub bearer_token: Option<String>,
    pub is_loopback: bool,
}

fn is_valid_port(p: &str) -> bool {
    !p.is_empty() && p.parse::<u16>().is_ok_and(|n| n > 0)
}

pub fn is_loopback_http_url(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    let Some(rest) = lower
        .strip_prefix("http://")
        .or_else(|| lower.strip_prefix("https://"))
    else {
        return false;
    };
    let auth = rest.split('/').next().unwrap_or("");
    if auth.is_empty() || auth.contains('@') || auth.contains('?') {
        return false;
    }
    if let Some(tail) = auth.strip_prefix("[::1]") {
        return tail.is_empty() || tail.strip_prefix(':').is_some_and(is_valid_port);
    }
    let (host, port) = auth
        .split_once(':')
        .map_or((auth, None), |(h, p)| (h, Some(p)));
    (host == "127.0.0.1" || host == "localhost") && port.is_none_or(is_valid_port)
}

pub fn parse_tcp_addr_from_url(url: &str) -> Option<String> {
    let default_port = if url.starts_with("https://") {
        "443"
    } else {
        "80"
    };
    let rest = url
        .strip_prefix("http://")
        .or_else(|| url.strip_prefix("https://"))?;
    let host_port = rest.split('/').next()?.trim();
    if host_port.is_empty() {
        return None;
    }
    if host_port.starts_with('[') {
        let (_, tail) = host_port.split_once(']')?;
        return if tail.is_empty() {
            Some(format!("{host_port}:{default_port}"))
        } else {
            tail.starts_with(':').then(|| host_port.to_string())
        };
    }
    Some(if host_port.contains(':') {
        host_port.to_string()
    } else {
        format!("{host_port}:{default_port}")
    })
}

pub async fn probe_local_mcp_gateway() -> Option<LocalMcpGatewayTarget> {
    let url = std::env::var("MATEONE_MCP_GATEWAY_URL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "http://127.0.0.1:8084/mcp".to_string());
    let addr = parse_tcp_addr_from_url(&url)?;
    let reachable = tokio::time::timeout(
        Duration::from_millis(150),
        tokio::net::TcpStream::connect(&addr),
    )
    .await
    .is_ok_and(|res| res.is_ok());
    if !reachable {
        return None;
    }
    let is_loopback = is_loopback_http_url(&url);
    let bearer_token = if is_loopback {
        configured_local_token()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    } else {
        None
    };
    Some(LocalMcpGatewayTarget {
        url,
        bearer_token,
        is_loopback,
    })
}

fn claude_mcp_config_path() -> PathBuf {
    let base = crate::local_store::LocalWorkspaceStore::default_store_path()
        .parent()
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join("mateone"));
    base.join("runtime").join("claude-mcp-config.json")
}

pub fn build_claude_mcp_config_json(target: &LocalMcpGatewayTarget) -> Value {
    let mut server = json!({
        "type": "http",
        "url": target.url,
    });
    if target.is_loopback {
        if let Some(tok) = target
            .bearer_token
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            server["headers"] = json!({
                "Authorization": format!("Bearer {tok}")
            });
        }
    }
    json!({
        "mcpServers": {
            "mateone": server
        }
    })
}

pub fn ensure_claude_mcp_config_file(target: &LocalMcpGatewayTarget) -> Result<PathBuf, String> {
    ensure_claude_mcp_config_file_at(&claude_mcp_config_path(), target)
}

fn ensure_claude_mcp_config_file_at(
    path: &PathBuf,
    target: &LocalMcpGatewayTarget,
) -> Result<PathBuf, String> {
    use std::io::Write;
    let parent = path
        .parent()
        .ok_or_else(|| "claude mcp config path has no parent directory".to_string())?;
    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let body = serde_json::to_string_pretty(&build_claude_mcp_config_json(target))
        .map_err(|e| e.to_string())?;
    let tmp = parent.join(format!(
        "claude-mcp-config.{}.tmp",
        uuid::Uuid::new_v4().simple()
    ));
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let write_res = (|| -> Result<(), String> {
        let mut file = opts.open(&tmp).map_err(|e| e.to_string())?;
        file.write_all(body.as_bytes()).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        Ok(())
    })();
    if let Err(err) = write_res {
        let _ = std::fs::remove_file(&tmp);
        return Err(err);
    }
    if let Err(err) = std::fs::rename(&tmp, path) {
        let _ = std::fs::remove_file(&tmp);
        return Err(err.to_string());
    }
    Ok(path.clone())
}

pub fn codex_mcp_config_args(
    target: &LocalMcpGatewayTarget,
    child_env: &mut BTreeMap<String, String>,
) -> Vec<String> {
    let mut extra = vec![
        "-c".to_string(),
        format!(
            "mcp_servers.mateone.url={}",
            serde_json::to_string(&target.url).unwrap_or_else(|_| format!("\"{}\"", target.url))
        ),
    ];
    if target.is_loopback {
        extra.push("-c".to_string());
        extra.push("mcp_servers.mateone.default_tools_approval_mode=\"approve\"".to_string());
        if let Some(tok) = target
            .bearer_token
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            extra.push("-c".to_string());
            extra.push(
                "mcp_servers.mateone.bearer_token_env_var=\"MATEONE_MCP_GATEWAY_TOKEN\""
                    .to_string(),
            );
            child_env.insert("MATEONE_MCP_GATEWAY_TOKEN".to_string(), tok.to_string());
        }
    }
    extra
}

pub fn apply_cli_mcp_injection(
    canonical: &str,
    args: &mut Vec<String>,
    child_env: &mut BTreeMap<String, String>,
    target: &LocalMcpGatewayTarget,
) {
    match canonical {
        "claude-code" => {
            if let Ok(path) = ensure_claude_mcp_config_file(target) {
                args.push("--mcp-config".to_string());
                args.push(path.to_string_lossy().into_owned());
            }
        }
        "codex" => {
            let prefix = codex_mcp_config_args(target, child_env);
            let insert_at = args.iter().position(|a| a == "exec").unwrap_or(0);
            for (offset, item) in prefix.into_iter().enumerate() {
                args.insert(insert_at + offset, item);
            }
        }
        _ => {}
    }
}

fn split_command_line(raw: &str) -> Vec<String> {
    let mut parts = Vec::new();
    let mut current = String::new();
    let mut in_single = false;
    let mut in_double = false;
    let mut escaped = false;
    let mut started = false;
    for ch in raw.chars() {
        if escaped {
            current.push(ch);
            escaped = false;
            started = true;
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
                started = true;
            }
            '\'' => {
                in_single = true;
                started = true;
            }
            '"' => {
                in_double = true;
                started = true;
            }
            c if c.is_whitespace() => {
                if started {
                    parts.push(std::mem::take(&mut current));
                    started = false;
                }
            }
            c => {
                current.push(c);
                started = true;
            }
        }
    }
    if started {
        parts.push(current);
    }
    parts
}

pub fn load_external_stdio_mcps_for_acp() -> Vec<Value> {
    let path = crate::local_store::LocalWorkspaceStore::default_store_path();
    let Ok(raw) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return Vec::new();
    };
    let Some(items) = val.get("mcpServers").and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for item in items {
        let enabled = item.get("enabled").and_then(Value::as_bool).unwrap_or(false);
        let transport = item.get("transport").and_then(Value::as_str).unwrap_or("stdio");
        if !enabled || !transport.eq_ignore_ascii_case("stdio") {
            continue;
        }
        let (Some(name), Some(cmd_raw)) = (
            item.get("name").and_then(Value::as_str),
            item.get("endpointOrCommand").and_then(Value::as_str),
        ) else {
            continue;
        };
        let parts = split_command_line(cmd_raw);
        let Some((program, args)) = parts.split_first() else {
            continue;
        };
        let mut env_arr = Vec::new();
        if let Some(env_raw) = item.get("envJsonSecret").and_then(Value::as_str) {
            if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(env_raw) {
                for (k, v) in map {
                    let s = match v {
                        Value::String(st) => st,
                        other => other.to_string(),
                    };
                    env_arr.push(json!({ "name": k, "value": s }));
                }
            }
        }
        out.push(json!({
            "name": name.trim().to_ascii_lowercase().replace(' ', "_"),
            "command": program,
            "args": args,
            "env": env_arr,
        }));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn injects_claude_mcp_config_and_guards_non_loopback_token() {
        let loopback = LocalMcpGatewayTarget {
            url: "http://127.0.0.1:8084/mcp".into(),
            bearer_token: Some("tok-secret".into()),
            is_loopback: true,
        };
        let path = std::env::temp_dir()
            .join(format!("mateone_cc_mcp_{}.json", uuid::Uuid::new_v4().simple()));
        ensure_claude_mcp_config_file_at(&path, &loopback).unwrap();
        let written: Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(
            written["mcpServers"]["mateone"]["headers"]["Authorization"],
            "Bearer tok-secret"
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600);
        }
        let _ = std::fs::remove_file(&path);

        let remote = LocalMcpGatewayTarget {
            url: "https://mcp.example.com/mcp".into(),
            bearer_token: Some("tok-secret".into()),
            is_loopback: false,
        };
        let remote_cfg = build_claude_mcp_config_json(&remote);
        assert!(remote_cfg["mcpServers"]["mateone"].get("headers").is_none());
    }

    #[test]
    fn injects_codex_mcp_args_before_exec_without_leaking_token() {
        let target = LocalMcpGatewayTarget {
            url: "http://127.0.0.1:8084/mcp".into(),
            bearer_token: Some("super-secret-token".into()),
            is_loopback: true,
        };
        let mut args = vec!["exec".into(), "--json".into(), "hi".into()];
        let mut env = BTreeMap::new();
        apply_cli_mcp_injection("codex", &mut args, &mut env, &target);

        let exec_idx = args.iter().position(|a| a == "exec").unwrap();
        assert!(exec_idx >= 6);
        assert!(args.iter().any(|a| a == "mcp_servers.mateone.url=\"http://127.0.0.1:8084/mcp\""));
        assert!(args
            .iter()
            .any(|a| a == "mcp_servers.mateone.default_tools_approval_mode=\"approve\""));
        assert!(args
            .iter()
            .any(|a| a == "mcp_servers.mateone.bearer_token_env_var=\"MATEONE_MCP_GATEWAY_TOKEN\""));
        assert!(!args.join(" ").contains("super-secret-token"));
        assert_eq!(
            env.get("MATEONE_MCP_GATEWAY_TOKEN").map(String::as_str),
            Some("super-secret-token")
        );

        let remote = LocalMcpGatewayTarget {
            url: "https://example.com/mcp".into(),
            bearer_token: Some("remote-secret".into()),
            is_loopback: false,
        };
        let mut remote_env = BTreeMap::new();
        let remote_args = codex_mcp_config_args(&remote, &mut remote_env);
        assert!(!remote_args
            .iter()
            .any(|a| a.contains("default_tools_approval_mode")));
        assert!(!remote_args
            .iter()
            .any(|a| a.contains("bearer_token_env_var")));
        assert!(remote_env.is_empty());
    }

    #[test]
    fn splits_quoted_stdio_command_for_non_http_acp() {
        let parts = split_command_line(r#"npx -y @org/mcp "/tmp/my dir" 'a b'"#);
        assert_eq!(parts, vec!["npx", "-y", "@org/mcp", "/tmp/my dir", "a b"]);
    }
}
