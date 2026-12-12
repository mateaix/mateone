use chrono::Utc;
use mateone_collections::{FxHashMap, RwLock};
use mateone_core::protocol::device_link::{RelayErrorCode, MAX_FRAME_BYTES};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshHostEntry {
    pub alias: String,
    pub hostname: String,
    pub user: String,
    pub port: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub identity_file: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub proxy_jump: Option<String>,
    pub status: String,
    pub last_checked_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NdjsonRpcFrame {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub method: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub params: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Parses OpenSSH `~/.ssh/config` content into structured `SshHostEntry` records,
/// skipping wildcard (`*`) host patterns.
pub fn parse_ssh_config(text: &str) -> Vec<SshHostEntry> {
    let mut entries = Vec::new();
    let mut current_aliases: Vec<String> = Vec::new();
    let mut hostname: Option<String> = None;
    let mut user: Option<String> = None;
    let mut port: u16 = 22;
    let mut identity_file: Option<String> = None;
    let mut proxy_jump: Option<String> = None;

    let flush = |entries: &mut Vec<SshHostEntry>,
                 aliases: &mut Vec<String>,
                 hn: &mut Option<String>,
                 u: &mut Option<String>,
                 p: &mut u16,
                 id_f: &mut Option<String>,
                 pj: &mut Option<String>| {
        for alias in aliases.drain(..) {
            if alias.contains('*') || alias.contains('?') {
                continue;
            }
            entries.push(SshHostEntry {
                hostname: hn.clone().unwrap_or_else(|| alias.clone()),
                alias,
                user: u.clone().unwrap_or_else(|| "root".into()),
                port: *p,
                identity_file: id_f.clone(),
                proxy_jump: pj.clone(),
                status: "configured".into(),
                last_checked_ms: 0,
            });
        }
        *hn = None;
        *u = None;
        *p = 22;
        *id_f = None;
        *pj = None;
    };

    for raw_line in text.lines() {
        let line = raw_line.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }
        let mut parts = line.splitn(2, |c: char| c.is_whitespace() || c == '=');
        let key = parts.next().unwrap_or("").trim().to_ascii_lowercase();
        let val = parts.next().unwrap_or("").trim().trim_start_matches('=').trim();
        if val.is_empty() {
            continue;
        }

        if key == "host" {
            flush(
                &mut entries,
                &mut current_aliases,
                &mut hostname,
                &mut user,
                &mut port,
                &mut identity_file,
                &mut proxy_jump,
            );
            current_aliases = val.split_whitespace().map(ToString::to_string).collect();
        } else if !current_aliases.is_empty() {
            match key.as_str() {
                "hostname" => hostname = Some(val.to_string()),
                "user" => user = Some(val.to_string()),
                "port" => {
                    if let Ok(parsed) = val.parse::<u16>() {
                        port = parsed;
                    }
                }
                "identityfile" => identity_file = Some(val.to_string()),
                "proxyjump" => proxy_jump = Some(val.to_string()),
                _ => {}
            }
        }
    }
    flush(
        &mut entries,
        &mut current_aliases,
        &mut hostname,
        &mut user,
        &mut port,
        &mut identity_file,
        &mut proxy_jump,
    );
    entries
}

pub fn encode_ndjson_line(frame: &NdjsonRpcFrame) -> Result<String, RelayErrorCode> {
    let mut line = serde_json::to_string(frame).map_err(|_| RelayErrorCode::BadRequest)?;
    if line.len() + 1 > MAX_FRAME_BYTES {
        return Err(RelayErrorCode::PayloadTooLarge);
    }
    line.push('\n');
    Ok(line)
}

pub fn decode_ndjson_stream(stream: &str) -> Result<Vec<NdjsonRpcFrame>, RelayErrorCode> {
    let mut frames = Vec::new();
    for line in stream.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.len() > MAX_FRAME_BYTES {
            return Err(RelayErrorCode::PayloadTooLarge);
        }
        let frame: NdjsonRpcFrame =
            serde_json::from_str(trimmed).map_err(|_| RelayErrorCode::BadRequest)?;
        frames.push(frame);
    }
    Ok(frames)
}

pub struct SshHostPool {
    hosts: RwLock<FxHashMap<String, SshHostEntry>>,
}

impl Default for SshHostPool {
    fn default() -> Self {
        Self::new()
    }
}

impl SshHostPool {
    pub fn new() -> Self {
        Self {
            hosts: RwLock::new(FxHashMap::default()),
        }
    }

    pub fn import_config(&self, config_text: &str) -> Vec<SshHostEntry> {
        let parsed = parse_ssh_config(config_text);
        let now = Utc::now().timestamp_millis();
        let mut guard = self.hosts.write();
        let mut out = Vec::with_capacity(parsed.len());
        for mut entry in parsed {
            entry.last_checked_ms = now;
            guard.insert(entry.alias.clone(), entry.clone());
            out.push(entry);
        }
        out
    }

    pub fn list_hosts(&self) -> Vec<SshHostEntry> {
        self.hosts.read().values().cloned().collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ssh_config_and_ndjson_frames() {
        let cfg = r#"
Host *
  ServerAliveInterval 60

Host gpu-node-1
  HostName 10.20.30.40
  User ubuntu
  Port 2222
  IdentityFile ~/.ssh/id_ed25519
  ProxyJump bastion.mate.vip

Host dev-box
  HostName dev.internal
  User mate
"#;
        let pool = SshHostPool::new();
        let hosts = pool.import_config(cfg);
        assert_eq!(hosts.len(), 2);
        assert_eq!(hosts[0].alias, "gpu-node-1");
        assert_eq!(hosts[0].port, 2222);
        assert_eq!(hosts[0].proxy_jump.as_deref(), Some("bastion.mate.vip"));

        let f1 = NdjsonRpcFrame {
            id: "1".into(),
            method: Some("daemon.ping".into()),
            params: Some(serde_json::json!({"ts": 123})),
            result: None,
            error: None,
        };
        let encoded = encode_ndjson_line(&f1).unwrap();
        let decoded = decode_ndjson_stream(&encoded).unwrap();
        assert_eq!(decoded, vec![f1]);
    }
}
