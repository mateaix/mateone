use std::collections::BTreeMap;
use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use mateone_collections::{FxHashMap, Mutex};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};

use crate::cli_adapter::{CliCredentialMode, CliTurnStreamRequest};
use crate::exec::check_destructive_command;
use crate::permission_gate::{assess_permission_risk, PermissionRiskLevel};
use crate::turn_guard::{PoolStats, WarmPoolEntry};

use super::protocol::{extract_acp_content_preview, select_permission_option};

const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(15);
const WARM_POOL_TTL: Duration = Duration::from_secs(180);
const MAX_WARM_PER_KEY: usize = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AcpPeerProfile {
    pub canonical_kind: &'static str,
    pub binary_candidates: &'static [&'static str],
    pub acp_args: &'static [&'static str],
    pub binary_label: &'static str,
}

pub fn acp_profile_for_harness(canonical: &str) -> Option<AcpPeerProfile> {
    match canonical {
        "kimi-code" => Some(AcpPeerProfile {
            canonical_kind: "kimi-code",
            binary_candidates: &["kimi"],
            acp_args: &["acp"],
            binary_label: "kimi acp",
        }),
        "opencode" => Some(AcpPeerProfile {
            canonical_kind: "opencode",
            binary_candidates: &["opencode"],
            acp_args: &["acp"],
            binary_label: "opencode acp",
        }),
        "gemini-cli" => Some(AcpPeerProfile {
            canonical_kind: "gemini-cli",
            binary_candidates: &["gemini"],
            acp_args: &["--acp", "--skip-trust"],
            binary_label: "gemini --acp",
        }),
        "qoder" => Some(AcpPeerProfile {
            canonical_kind: "qoder",
            binary_candidates: &["qodercli", "qoderclicn", "qoder"],
            acp_args: &["--acp"],
            binary_label: "qoder --acp",
        }),
        "qwen-code" => Some(AcpPeerProfile {
            canonical_kind: "qwen-code",
            binary_candidates: &["qwen"],
            acp_args: &["--acp"],
            binary_label: "qwen --acp",
        }),
        "codebuddy" => Some(AcpPeerProfile {
            canonical_kind: "codebuddy",
            binary_candidates: &["codebuddy", "codebuddy-code", "cbc"],
            acp_args: &["--acp"],
            binary_label: "codebuddy --acp",
        }),
        "workbuddy" => Some(AcpPeerProfile {
            canonical_kind: "workbuddy",
            binary_candidates: &["workbuddy", "workbuddy-cli", "workbuddy-acp"],
            acp_args: &["--acp"],
            binary_label: "workbuddy --acp",
        }),
        "iflow" => Some(AcpPeerProfile {
            canonical_kind: "iflow",
            binary_candidates: &["iflow"],
            acp_args: &["--experimental-acp"],
            binary_label: "iflow --acp",
        }),
        "deepseek-harness" => Some(AcpPeerProfile {
            canonical_kind: "deepseek-harness",
            binary_candidates: &["dsh", "deepseek-harness"],
            acp_args: &["--profile", "acp"],
            binary_label: "dsh --profile acp",
        }),
        "github-copilot" => Some(AcpPeerProfile {
            canonical_kind: "github-copilot",
            binary_candidates: &["copilot", "github-copilot-cli"],
            acp_args: &["--acp"],
            binary_label: "copilot --acp",
        }),
        "goose" => Some(AcpPeerProfile {
            canonical_kind: "goose",
            binary_candidates: &["goose"],
            acp_args: &["acp"],
            binary_label: "goose acp",
        }),
        "kiro" => Some(AcpPeerProfile {
            canonical_kind: "kiro",
            binary_candidates: &["kiro-cli", "kiro"],
            acp_args: &["acp"],
            binary_label: "kiro-cli acp",
        }),
        "auggie" => Some(AcpPeerProfile {
            canonical_kind: "auggie",
            binary_candidates: &["auggie"],
            acp_args: &["--acp"],
            binary_label: "auggie --acp",
        }),
        "kilo" => Some(AcpPeerProfile {
            canonical_kind: "kilo",
            binary_candidates: &["kilo", "kilocode"],
            acp_args: &["acp"],
            binary_label: "kilo acp",
        }),
        "vibe" => Some(AcpPeerProfile {
            canonical_kind: "vibe",
            binary_candidates: &["vibe-acp", "vibe"],
            acp_args: &["--acp"],
            binary_label: "vibe --acp",
        }),
        "rovo-dev" => Some(AcpPeerProfile {
            canonical_kind: "rovo-dev",
            binary_candidates: &["acli"],
            acp_args: &["rovodev", "acp"],
            binary_label: "acli rovodev acp",
        }),
        _ => None,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct AcpPoolKey {
    pub canonical_kind: &'static str,
    pub cwd: String,
    pub binary: String,
    pub credential_mode: &'static str,
    pub base_url: Option<String>,
    pub api_key: Option<String>,
    pub model: Option<String>,
}

impl AcpPoolKey {
    pub(super) fn from_req(
        canonical_kind: &'static str,
        cwd: &Path,
        binary: &str,
        req: &CliTurnStreamRequest,
    ) -> Self {
        let credential_mode = match req.credential_mode {
            CliCredentialMode::Native => "native",
            CliCredentialMode::Bridge => "bridge",
            CliCredentialMode::Custom => "custom",
        };
        let norm_opt = |v: &Option<String>| -> Option<String> {
            v.as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
        };
        Self {
            canonical_kind,
            cwd: cwd.to_string_lossy().into_owned(),
            binary: binary.to_string(),
            credential_mode,
            base_url: norm_opt(&req.base_url),
            api_key: norm_opt(&req.api_key),
            model: norm_opt(&req.model),
        }
    }
}

#[derive(Debug, Clone)]
pub struct RpcError {
    pub code: Option<i64>,
    pub message: String,
}

impl RpcError {
    pub(super) fn plain(message: impl Into<String>) -> Self {
        Self {
            code: None,
            message: message.into(),
        }
    }

    pub(crate) fn is_auth_required(&self) -> bool {
        if self.code == Some(-32000) {
            return true;
        }
        let lower = self.message.to_ascii_lowercase();
        [
            "authentication required",
            "has no credential configured",
            "gemini api key",
            "missing or not configured",
            "not logged in",
            "login required",
            "auth login",
            "please set an auth method",
            "unauthorized",
            "invalid api key",
            "no api key",
            "deepseek_api_key",
        ]
        .iter()
        .any(|needle| lower.contains(needle))
    }
}

pub struct AcpProcess {
    pub(super) child: Child,
    pub pid: u32,
    pub(super) stdin: ChildStdin,
    pub(super) stdout_lines: Lines<BufReader<ChildStdout>>,
    pub(super) next_id: u64,
    pub(super) stderr_tail: Arc<Mutex<String>>,
    pub(super) label: &'static str,
    pub(super) supports_load_session: bool,
    pub(super) supports_resume_session: bool,
    pub(super) supports_image_prompt: bool,
    pub(super) supports_http_mcp: bool,
}

impl AcpProcess {
    pub(super) async fn spawn(
        profile: AcpPeerProfile,
        binary: &str,
        cwd: &Path,
        child_env: &BTreeMap<String, String>,
    ) -> Result<Self, String> {
        let mut cmd = Command::new(binary);
        cmd.args(profile.acp_args)
            .current_dir(cwd)
            .env_clear()
            .envs(child_env)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to launch '{}': {e}", profile.binary_label))?;

        let pid = child.id().unwrap_or(0);
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| format!("{} missing stdin pipe", profile.binary_label))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| format!("{} missing stdout pipe", profile.binary_label))?;
        let stderr = child.stderr.take();

        let stderr_tail = Arc::new(Mutex::new(String::new()));
        let stderr_clone = stderr_tail.clone();
        tokio::spawn(async move {
            if let Some(se) = stderr {
                let mut reader = BufReader::new(se).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    let mut buf = stderr_clone.lock();
                    if buf.len() > 16 * 1024 {
                        let drain_to = buf.len() - 8 * 1024;
                        let cut = buf
                            .char_indices()
                            .find(|(idx, _)| *idx >= drain_to)
                            .map(|(idx, _)| idx)
                            .unwrap_or(drain_to);
                        buf.drain(..cut);
                    }
                    buf.push_str(&line);
                    buf.push('\n');
                }
            }
        });

        let mut proc = Self {
            child,
            pid,
            stdin,
            stdout_lines: BufReader::new(stdout).lines(),
            next_id: 1,
            stderr_tail,
            label: profile.binary_label,
            supports_load_session: false,
            supports_resume_session: false,
            supports_image_prompt: false,
            supports_http_mcp: false,
        };

        let init_params = json!({
            "protocolVersion": 1,
            "clientCapabilities": {},
            "clientInfo": {
                "name": "mateone",
                "version": env!("CARGO_PKG_VERSION")
            }
        });
        let init_res = proc
            .send_rpc_and_wait("initialize", init_params, "default")
            .await
            .map_err(|e| format!("{} initialize failed: {}", profile.binary_label, e.message))?;

        proc.supports_load_session = init_res
            .pointer("/agentCapabilities/loadSession")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        proc.supports_resume_session = init_res
            .pointer("/agentCapabilities/sessionCapabilities/resume")
            .is_some();
        proc.supports_image_prompt = init_res
            .pointer("/agentCapabilities/promptCapabilities/image")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        proc.supports_http_mcp = init_res
            .pointer("/agentCapabilities/mcpCapabilities/http")
            .and_then(Value::as_bool)
            .unwrap_or(false);

        Ok(proc)
    }

    pub(super) fn is_alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    pub(super) async fn kill(&mut self) {
        let _ = self.child.start_kill();
        let _ = tokio::time::timeout(Duration::from_secs(2), self.child.wait()).await;
    }

    pub(super) async fn write_json(&mut self, val: &Value) -> Result<(), String> {
        let mut line = serde_json::to_string(val).map_err(|e| e.to_string())?;
        line.push('\n');
        self.stdin
            .write_all(line.as_bytes())
            .await
            .map_err(|e| format!("{} stdin write failed: {e}", self.label))?;
        self.stdin
            .flush()
            .await
            .map_err(|e| format!("{} stdin flush failed: {e}", self.label))?;
        Ok(())
    }

    pub(super) async fn reply_server_request(
        &mut self,
        id: &Value,
        method: &str,
        params: &Value,
        perm_mode: &str,
    ) -> Result<(), String> {
        let reply = if method == "session/request_permission" {
            let (option_id, blocked_reason) = resolve_pooled_permission_option(params, perm_mode);
            if let Some(reason) = blocked_reason {
                tracing::warn!(
                    "{} blocked pooled ACP permission request (perm_mode={perm_mode}): {reason}",
                    self.label
                );
            }
            json!({
                "jsonrpc": "2.0",
                "id": id,
                "result": {
                    "outcome": {
                        "outcome": "selected",
                        "optionId": option_id
                    }
                }
            })
        } else {
            json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": {
                    "code": -32601,
                    "message": format!("Unsupported server request: {method}")
                }
            })
        };
        self.write_json(&reply).await
    }

    pub(super) async fn send_rpc_and_wait(
        &mut self,
        method: &str,
        params: Value,
        perm_mode: &str,
    ) -> Result<Value, RpcError> {
        let req_id = self.next_id;
        self.next_id += 1;

        self.write_json(&json!({
            "jsonrpc": "2.0",
            "id": req_id,
            "method": method,
            "params": params
        }))
        .await
        .map_err(RpcError::plain)?;

        let label = self.label;
        let wait_fut = async {
            loop {
                let line = self
                    .stdout_lines
                    .next_line()
                    .await
                    .map_err(|e| RpcError::plain(format!("{label} stdout read error: {e}")))?
                    .ok_or_else(|| RpcError::plain(format!("{label} closed stdout unexpectedly")))?;
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                    continue;
                };

                if let (Some(srv_id), Some(srv_method)) =
                    (val.get("id"), val.get("method").and_then(Value::as_str))
                {
                    let srv_params = val.get("params").unwrap_or(&Value::Null);
                    self.reply_server_request(srv_id, srv_method, srv_params, perm_mode)
                        .await
                        .map_err(RpcError::plain)?;
                    continue;
                }

                if val.get("id").and_then(Value::as_u64) == Some(req_id) {
                    if let Some(err) = val.get("error") {
                        let code = err.get("code").and_then(Value::as_i64);
                        let msg = super::extract_acp_error_text(err);
                        return Err(RpcError { code, message: msg });
                    }
                    return Ok(val.get("result").cloned().unwrap_or(Value::Null));
                }
            }
        };

        tokio::time::timeout(HANDSHAKE_TIMEOUT, wait_fut)
            .await
            .map_err(|_| RpcError::plain(format!("{label} '{method}' timed out")))?
    }
}

struct PooledAcp {
    proc: AcpProcess,
    returned_at: Instant,
}

#[derive(Default)]
pub struct AcpProcessPool {
    idle: Mutex<FxHashMap<AcpPoolKey, Vec<PooledAcp>>>,
    evicted_total: AtomicU64,
}

impl AcpProcessPool {
    pub fn new() -> Self {
        Self::default()
    }

    /// Snapshot idle count, key count, and cumulative evictions.
    pub fn stats(&self) -> PoolStats {
        let map = self.idle.lock();
        let idle_processes = map.values().map(Vec::len).sum();
        PoolStats {
            idle_processes,
            active_keys: map.len(),
            evicted_total: self.evicted_total.load(Ordering::Relaxed),
        }
    }

    pub fn list_warm_processes(&self) -> Vec<WarmPoolEntry> {
        let map = self.idle.lock();
        let mut out = Vec::new();
        for (key, list) in map.iter() {
            for entry in list {
                out.push(WarmPoolEntry {
                    harness: key.canonical_kind.to_string(),
                    cwd: key.cwd.clone(),
                    pid: entry.proc.pid,
                    idle_secs: entry.returned_at.elapsed().as_secs(),
                });
            }
        }
        out
    }

    /// Evict expired or dead warm ACP processes without holding the pool lock across awaits.
    pub async fn evict_expired(&self) -> usize {
        let mut stale: Vec<AcpProcess> = Vec::new();
        {
            let mut map = self.idle.lock();
            map.retain(|_, list| {
                let mut kept = Vec::with_capacity(list.len());
                for mut entry in list.drain(..) {
                    if entry.returned_at.elapsed() > WARM_POOL_TTL || !entry.proc.is_alive() {
                        stale.push(entry.proc);
                    } else {
                        kept.push(entry);
                    }
                }
                *list = kept;
                !list.is_empty()
            });
        }
        let count = stale.len();
        if count > 0 {
            self.evicted_total.fetch_add(count as u64, Ordering::Relaxed);
            for mut proc in stale {
                proc.kill().await;
            }
        }
        count
    }

    /// Terminate all pooled ACP worker processes during daemon shutdown.
    pub async fn shutdown_all(&self) -> usize {
        let all: Vec<AcpProcess> = {
            let mut map = self.idle.lock();
            map.drain()
                .flat_map(|(_, list)| list.into_iter().map(|entry| entry.proc))
                .collect()
        };
        let count = all.len();
        if count > 0 {
            self.evicted_total.fetch_add(count as u64, Ordering::Relaxed);
            for mut proc in all {
                proc.kill().await;
            }
        }
        count
    }

    pub(super) fn take_warm(&self, key: &AcpPoolKey) -> Option<AcpProcess> {
        let mut stale: Vec<AcpProcess> = Vec::new();
        let chosen = {
            let mut map = self.idle.lock();
            if let Some(list) = map.get_mut(key) {
                let mut picked = None;
                while let Some(mut entry) = list.pop() {
                    if entry.returned_at.elapsed() > WARM_POOL_TTL || !entry.proc.is_alive() {
                        stale.push(entry.proc);
                        continue;
                    }
                    picked = Some(entry.proc);
                    break;
                }
                if list.is_empty() {
                    map.remove(key);
                }
                picked
            } else {
                None
            }
        };
        if !stale.is_empty() {
            self.evicted_total.fetch_add(stale.len() as u64, Ordering::Relaxed);
            tokio::spawn(async move {
                for mut p in stale {
                    p.kill().await;
                }
            });
        }
        chosen
    }

    pub(super) fn return_warm(&self, key: AcpPoolKey, mut proc: AcpProcess) {
        if !proc.is_alive() {
            return;
        }
        let mut evicted: Vec<AcpProcess> = Vec::new();
        {
            let mut map = self.idle.lock();
            map.retain(|_, list| {
                let mut kept = Vec::with_capacity(list.len());
                for mut entry in list.drain(..) {
                    if entry.returned_at.elapsed() > WARM_POOL_TTL || !entry.proc.is_alive() {
                        evicted.push(entry.proc);
                    } else {
                        kept.push(entry);
                    }
                }
                *list = kept;
                !list.is_empty()
            });

            let list = map.entry(key).or_default();
            if list.len() >= MAX_WARM_PER_KEY {
                let oldest = list.remove(0);
                evicted.push(oldest.proc);
            }
            list.push(PooledAcp {
                proc,
                returned_at: Instant::now(),
            });
        }
        if !evicted.is_empty() {
            self.evicted_total.fetch_add(evicted.len() as u64, Ordering::Relaxed);
            tokio::spawn(async move {
                for mut p in evicted {
                    p.kill().await;
                }
            });
        }
    }
}

pub(super) fn resolve_pooled_permission_option(
    params: &Value,
    perm_mode: &str,
) -> (String, Option<String>) {
    let tool_call = params.get("toolCall").unwrap_or(params);
    let kind = tool_call
        .get("kind")
        .and_then(Value::as_str)
        .unwrap_or("tool");
    let title = tool_call
        .get("title")
        .and_then(Value::as_str)
        .unwrap_or("");
    let detail = extract_acp_content_preview(tool_call, false);
    let combined = format!("{title}\n{detail}");

    if let Some(pattern) = check_destructive_command(&combined) {
        return (
            select_permission_option(params, "plan"),
            Some(format!("Blocked destructive ACP command pattern: {pattern}")),
        );
    }

    let (risk, reasons) = assess_permission_risk(kind, title, &detail);
    if risk == PermissionRiskLevel::Critical
        || (risk == PermissionRiskLevel::High && perm_mode != "bypassPermissions")
    {
        let reason = if reasons.is_empty() {
            format!("Blocked {risk:?} risk ACP tool request")
        } else {
            reasons.join("; ")
        };
        return (select_permission_option(params, "plan"), Some(reason));
    }

    (select_permission_option(params, perm_mode), None)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_params(title: &str, command: &str) -> Value {
        json!({
            "toolCall": {
                "kind": "execute",
                "title": title,
                "rawInput": { "command": command }
            },
            "options": [
                { "optionId": "approve_once", "name": "Approve once", "kind": "allow_once" },
                { "optionId": "approve_always", "name": "Approve always", "kind": "allow_always" },
                { "optionId": "reject_once", "name": "Reject", "kind": "reject_once" }
            ]
        })
    }

    #[test]
    fn pooled_permission_rejects_destructive_command_even_in_bypass_mode() {
        let params = sample_params("Run shell command", "rm -rf /");
        let (option_id, reason) = resolve_pooled_permission_option(&params, "bypassPermissions");
        assert_eq!(option_id, "reject_once");
        assert!(reason.as_deref().unwrap_or("").contains("rm -rf /"));
    }

    #[test]
    fn pooled_permission_allows_safe_command_according_to_mode() {
        let params = sample_params("Check status", "git status");
        assert_eq!(
            resolve_pooled_permission_option(&params, "default"),
            ("approve_once".to_string(), None)
        );
        assert_eq!(
            resolve_pooled_permission_option(&params, "bypassPermissions"),
            ("approve_always".to_string(), None)
        );
        assert_eq!(
            resolve_pooled_permission_option(&params, "plan"),
            ("reject_once".to_string(), None)
        );
    }
}
