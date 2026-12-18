use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkspacePortEntry {
    pub port: u16,
    pub pid: u32,
    pub process_name: String,
    pub command: String,
    pub bind_host: String,
    pub connect_host: String,
    pub url: String,
    pub in_workspace: bool,
    pub attribution: String,
    pub is_mateone: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspacePortScanResult {
    pub platform: String,
    pub ports: Vec<WorkspacePortEntry>,
    pub scanned_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KillPortResult {
    pub ok: bool,
    pub pid: u32,
    pub port: u16,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawListeningSocket {
    pub pid: u32,
    pub process_name: String,
    pub bind_host: String,
    pub connect_host: String,
    pub port: u16,
    pub is_ipv6: bool,
}

pub fn is_mateone_core_port(port: u16) -> bool {
    matches!(port, 8081..=8084 | 18080 | 5173 | 1420 | 1421)
}

pub fn normalize_connect_host(bind_host: &str) -> String {
    let trimmed = bind_host.trim().trim_start_matches('[').trim_end_matches(']');
    if trimmed.is_empty()
        || trimmed == "*"
        || trimmed == "0.0.0.0"
        || trimmed == "::"
        || trimmed == "::1"
    {
        "127.0.0.1".to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn format_listener_url(connect_host: &str, port: u16) -> String {
    let scheme = if port == 443 { "https" } else { "http" };
    if connect_host.contains(':') {
        format!("{scheme}://[{connect_host}]:{port}")
    } else {
        format!("{scheme}://{connect_host}:{port}")
    }
}

pub fn unescape_lsof_field(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut decoded: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if i + 3 < bytes.len() && bytes[i] == b'\\' && bytes[i + 1] == b'x' {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 2..i + 4]) {
                if let Ok(val) = u8::from_str_radix(hex, 16) {
                    decoded.push(val);
                    i += 4;
                    continue;
                }
            }
        }
        decoded.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&decoded).into_owned()
}

pub fn parse_address_and_port(raw: &str) -> Option<(String, String, u16, bool)> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    // lsof can append " (LISTEN)" if invoked without -F; strip trailing parenthesized state.
    let addr = trimmed
        .split_whitespace()
        .next()
        .unwrap_or(trimmed);
    let colon_pos = addr.rfind(':')?;
    let host_part = &addr[..colon_pos];
    let port_part = &addr[colon_pos + 1..];
    let port: u16 = port_part.parse().ok()?;
    if port == 0 {
        return None;
    }
    let clean_host = host_part
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_string();
    let is_ipv6 = host_part.starts_with('[') || clean_host.contains(':');
    let bind_host = if clean_host.is_empty() {
        "*".to_string()
    } else {
        clean_host
    };
    let connect_host = normalize_connect_host(&bind_host);
    Some((bind_host, connect_host, port, is_ipv6))
}

pub fn dedupe_raw_sockets(sockets: Vec<RawListeningSocket>) -> Vec<RawListeningSocket> {
    // Keyed by (pid, port); prefer IPv4 over IPv6 when a server binds dual-stack.
    let mut by_key: BTreeMap<(u32, u16), RawListeningSocket> = BTreeMap::new();
    for sock in sockets {
        let key = (sock.pid, sock.port);
        match by_key.get(&key) {
            Some(existing) if !existing.is_ipv6 => {}
            _ => {
                by_key.insert(key, sock);
            }
        }
    }
    by_key.into_values().collect()
}

pub fn parse_lsof_listening_output(output: &str) -> Vec<RawListeningSocket> {
    let mut out = Vec::new();
    let mut current_pid: Option<u32> = None;
    let mut current_cmd = String::new();

    for line in output.lines() {
        let Some(tag) = line.chars().next() else {
            continue;
        };
        let value = &line[tag.len_utf8()..];
        match tag {
            'p' => {
                current_pid = value.trim().parse::<u32>().ok();
                current_cmd.clear();
            }
            'c' => {
                current_cmd = unescape_lsof_field(value.trim());
            }
            'n' => {
                if let Some(pid) = current_pid {
                    if let Some((bind_host, connect_host, port, is_ipv6)) =
                        parse_address_and_port(value)
                    {
                        out.push(RawListeningSocket {
                            pid,
                            process_name: if current_cmd.is_empty() {
                                format!("pid-{pid}")
                            } else {
                                current_cmd.clone()
                            },
                            bind_host,
                            connect_host,
                            port,
                            is_ipv6,
                        });
                    }
                }
            }
            _ => {}
        }
    }

    dedupe_raw_sockets(out)
}

pub fn parse_lsof_cwd_output(output: &str) -> HashMap<u32, String> {
    let mut map = HashMap::new();
    let mut current_pid: Option<u32> = None;
    for line in output.lines() {
        let Some(tag) = line.chars().next() else {
            continue;
        };
        let value = &line[tag.len_utf8()..];
        match tag {
            'p' => {
                current_pid = value.trim().parse::<u32>().ok();
            }
            'n' => {
                if let Some(pid) = current_pid {
                    let path = unescape_lsof_field(value.trim());
                    if !path.is_empty() {
                        map.entry(pid).or_insert(path);
                    }
                }
            }
            _ => {}
        }
    }
    map
}

pub fn parse_ss_listening_output(output: &str) -> Vec<RawListeningSocket> {
    let mut out = Vec::new();
    for line in output.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with("State") || trimmed.starts_with("Netid") {
            continue;
        }
        let cols: Vec<&str> = trimmed.split_whitespace().collect();
        if cols.len() < 4 {
            continue;
        }
        // `ss -tlnpH`: Recv-Q Send-Q Local Address:Port Peer Address:Port Process
        let local_addr = cols
            .iter()
            .find(|c| c.contains(':') && !c.starts_with("users:"))
            .copied()
            .unwrap_or("");
        let Some((bind_host, connect_host, port, is_ipv6)) = parse_address_and_port(local_addr)
        else {
            continue;
        };
        let process_col = cols.last().copied().unwrap_or("");
        let pid = extract_between(process_col, "pid=", ",")
            .and_then(|s| s.parse::<u32>().ok())
            .unwrap_or(0);
        if pid == 0 {
            continue;
        }
        let proc_name = extract_between(process_col, "((\"", "\"")
            .unwrap_or("process")
            .to_string();
        out.push(RawListeningSocket {
            pid,
            process_name: proc_name,
            bind_host,
            connect_host,
            port,
            is_ipv6,
        });
    }
    dedupe_raw_sockets(out)
}

fn extract_between<'a>(haystack: &'a str, start: &str, end: &str) -> Option<&'a str> {
    let s = haystack.find(start)? + start.len();
    let rest = &haystack[s..];
    let e = rest.find(end).unwrap_or(rest.len());
    Some(&rest[..e])
}

fn query_raw_listening_sockets() -> Vec<RawListeningSocket> {
    // Non-blocking flags `-O -b -w` avoid hangs on unresponsive network mounts on macOS/Unix.
    for lsof_bin in ["/usr/sbin/lsof", "lsof"] {
        if let Ok(output) = Command::new(lsof_bin)
            .args(["-O", "-b", "-w", "-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pcn"])
            .output()
        {
            if output.status.success() || !output.stdout.is_empty() {
                let parsed = parse_lsof_listening_output(&String::from_utf8_lossy(&output.stdout));
                if !parsed.is_empty() {
                    return parsed;
                }
            }
        }
    }

    if let Ok(output) = Command::new("ss").args(["-tlnpH"]).output() {
        if output.status.success() {
            return parse_ss_listening_output(&String::from_utf8_lossy(&output.stdout));
        }
    }

    Vec::new()
}

fn query_process_commands(pids: &[u32]) -> HashMap<u32, String> {
    if pids.is_empty() {
        return HashMap::new();
    }
    let pid_list = pids
        .iter()
        .map(u32::to_string)
        .collect::<Vec<_>>()
        .join(",");
    let Ok(output) = Command::new("ps")
        .args(["-p", &pid_list, "-o", "pid=,command="])
        .output()
    else {
        return HashMap::new();
    };
    let mut map = HashMap::new();
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        let trimmed = line.trim_start();
        let Some(ws) = trimmed.find(char::is_whitespace) else {
            continue;
        };
        if let Ok(pid) = trimmed[..ws].trim().parse::<u32>() {
            let cmd = trimmed[ws..].trim().to_string();
            if !cmd.is_empty() {
                map.insert(pid, cmd);
            }
        }
    }
    map
}

fn query_process_cwds(pids: &[u32]) -> HashMap<u32, String> {
    if pids.is_empty() {
        return HashMap::new();
    }
    let pid_list = pids
        .iter()
        .map(u32::to_string)
        .collect::<Vec<_>>()
        .join(",");
    for lsof_bin in ["/usr/sbin/lsof", "lsof"] {
        if let Ok(output) = Command::new(lsof_bin)
            .args(["-O", "-b", "-w", "-a", "-p", &pid_list, "-d", "cwd", "-F", "pn"])
            .output()
        {
            if !output.stdout.is_empty() {
                return parse_lsof_cwd_output(&String::from_utf8_lossy(&output.stdout));
            }
        }
    }
    HashMap::new()
}

fn normalize_path_prefix(path: &str) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| PathBuf::from(path))
}

pub fn scan_listening_ports(workspace_root: Option<&Path>) -> WorkspacePortScanResult {
    let raw = query_raw_listening_sockets();
    let visible: Vec<RawListeningSocket> = raw
        .into_iter()
        .filter(|s| s.port >= 1024 || s.port == 80 || s.port == 443)
        .collect();

    let unique_pids: Vec<u32> = visible
        .iter()
        .map(|s| s.pid)
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    let commands = query_process_commands(&unique_pids);
    let cwds = query_process_cwds(&unique_pids);

    let canonical_ws = workspace_root
        .filter(|p| !p.as_os_str().is_empty())
        .map(|p| std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf()));
    let ws_str = canonical_ws
        .as_ref()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();

    let mut entries: Vec<WorkspacePortEntry> = visible
        .into_iter()
        .map(|s| {
            let command = commands
                .get(&s.pid)
                .cloned()
                .unwrap_or_else(|| s.process_name.clone());
            let mut attribution = "none".to_string();
            let mut in_workspace = false;

            if let Some(ref ws_root) = canonical_ws {
                if let Some(cwd_raw) = cwds.get(&s.pid) {
                    let cwd_norm = normalize_path_prefix(cwd_raw);
                    if cwd_norm.starts_with(ws_root) {
                        in_workspace = true;
                        attribution = "cwd".to_string();
                    }
                }
                if !in_workspace && !ws_str.is_empty() && command.contains(&ws_str) {
                    in_workspace = true;
                    attribution = "command".to_string();
                }
            }

            let is_mateone = is_mateone_core_port(s.port) || s.pid == std::process::id();
            let url = format_listener_url(&s.connect_host, s.port);

            WorkspacePortEntry {
                port: s.port,
                pid: s.pid,
                process_name: s.process_name,
                command,
                bind_host: s.bind_host,
                connect_host: s.connect_host,
                url,
                in_workspace,
                attribution,
                is_mateone,
            }
        })
        .collect();

    entries.sort_by(|a, b| {
        b.in_workspace
            .cmp(&a.in_workspace)
            .then_with(|| a.is_mateone.cmp(&b.is_mateone))
            .then_with(|| a.port.cmp(&b.port))
    });

    WorkspacePortScanResult {
        platform: std::env::consts::OS.to_string(),
        ports: entries,
        scanned_at_ms: chrono::Utc::now().timestamp_millis(),
    }
}

pub fn kill_listening_port(pid: u32, port: u16) -> Result<KillPortResult, String> {
    if pid <= 1 {
        return Err("Refusing to signal system PID <= 1.".to_string());
    }
    if pid == std::process::id() {
        return Err("Refusing to terminate current runtime process.".to_string());
    }
    if is_mateone_core_port(port) {
        return Err(format!("Port {port} is a core MateOne service port."));
    }

    let current = scan_listening_ports(None);
    let matched = current
        .ports
        .iter()
        .find(|p| p.pid == pid && p.port == port)
        .ok_or_else(|| format!("PID {pid} is no longer listening on port {port}."))?;
    if matched.is_mateone {
        return Err(format!("Port {port} belongs to a core MateOne process."));
    }

    #[cfg(unix)]
    {
        let status = Command::new("kill")
            .args(["-TERM", &pid.to_string()])
            .status()
            .map_err(|e| format!("Failed to invoke kill: {e}"))?;
        if !status.success() {
            return Err(format!("SIGTERM failed for PID {pid}."));
        }
    }

    #[cfg(windows)]
    {
        let status = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .status()
            .map_err(|e| format!("Failed to invoke taskkill: {e}"))?;
        if !status.success() {
            return Err(format!("taskkill failed for PID {pid}."));
        }
    }

    Ok(KillPortResult {
        ok: true,
        pid,
        port,
        message: format!("Sent termination signal to PID {pid} (port {port})."),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_lsof_f_output_and_dedupes_dual_stack() {
        let sample = "\
p1234
cnode\\x20vite
f4
n[::]:5173
f5
n*:5173
p2222
cpython3
f7
n127.0.0.1:9000
p9999
cControlCenter
n*:5000
";
        let parsed = parse_lsof_listening_output(sample);
        assert_eq!(parsed.len(), 3);
        let vite = parsed.iter().find(|s| s.pid == 1234).unwrap();
        assert_eq!(vite.process_name, "node vite");
        assert_eq!(vite.port, 5173);
        // Should prefer IPv4 wildcard normalized to 127.0.0.1
        assert!(!vite.is_ipv6);
        assert_eq!(vite.connect_host, "127.0.0.1");

        let py = parsed.iter().find(|s| s.pid == 2222).unwrap();
        assert_eq!(py.connect_host, "127.0.0.1");
        assert_eq!(py.port, 9000);
    }

    #[test]
    fn parses_ss_output_cleanly() {
        let sample = "\
LISTEN 0 511 127.0.0.1:4173 0.0.0.0:* users:((\"vite\",pid=4242,fd=18))
LISTEN 0 128 [::]:8099 [::]:* users:((\"uvicorn\",pid=5151,fd=9))
";
        let parsed = parse_ss_listening_output(sample);
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].port, 4173);
        assert_eq!(parsed[0].process_name, "vite");
        assert_eq!(parsed[1].port, 8099);
        assert_eq!(parsed[1].connect_host, "127.0.0.1");
    }

    #[test]
    fn identifies_core_mateone_ports_and_guards_kill() {
        assert!(is_mateone_core_port(8082));
        assert!(is_mateone_core_port(18080));
        assert!(!is_mateone_core_port(3000));

        assert!(kill_listening_port(1, 3000).is_err());
        assert!(kill_listening_port(std::process::id(), 3000).is_err());
        assert!(kill_listening_port(99999, 8082).is_err());
    }

    #[test]
    fn preserves_utf8_cjk_lsof_escapes_and_brackets_ipv6_urls() {
        let escaped = r"dev\x20\xe9\xa1\xb9\xe7\x9b\xae";
        assert_eq!(unescape_lsof_field(escaped), "dev 项目");
        assert_eq!(format_listener_url("fe80::1", 5173), "http://[fe80::1]:5173");
        assert_eq!(format_listener_url("127.0.0.1", 443), "https://127.0.0.1:443");
    }
}
