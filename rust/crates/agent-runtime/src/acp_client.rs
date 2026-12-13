use std::collections::BTreeMap;
use std::convert::Infallible;
use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::response::sse::Event;
use mateone_collections::{FxHashMap, Mutex};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::{mpsc, oneshot};

use crate::cli_adapter::{
    build_cli_env_for_request, classify_cli_error, find_binary_candidates,
    format_empty_cli_output_error, preview_json, to_sse_event, ActiveCliTurns, CliCredentialMode,
    CliStreamEvent, CliTurnStreamRequest,
};
use crate::turn_guard::{
    format_tool_loop_error, format_turn_stall_error, PoolStats, ToolLoopDetector, TurnGuardConfig,
};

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
            binary_candidates: &["qodercli", "qoder"],
            acp_args: &["--acp"],
            binary_label: "qoder --acp",
        }),
        "qwen-code" => Some(AcpPeerProfile {
            canonical_kind: "qwen-code",
            binary_candidates: &["qwen"],
            acp_args: &["--acp"],
            binary_label: "qwen --acp",
        }),
        "iflow" => Some(AcpPeerProfile {
            canonical_kind: "iflow",
            binary_candidates: &["iflow"],
            acp_args: &["--experimental-acp"],
            binary_label: "iflow --acp",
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
    fn from_req(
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
    fn plain(message: impl Into<String>) -> Self {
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
        ]
        .iter()
        .any(|needle| lower.contains(needle))
    }
}

pub struct AcpProcess {
    child: Child,
    pub pid: u32,
    stdin: ChildStdin,
    stdout_lines: Lines<BufReader<ChildStdout>>,
    next_id: u64,
    stderr_tail: Arc<Mutex<String>>,
    label: &'static str,
}

impl AcpProcess {
    async fn spawn(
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
        };

        let init_params = json!({
            "protocolVersion": 1,
            "clientCapabilities": {},
            "clientInfo": {
                "name": "mateone",
                "version": "0.1.0"
            }
        });
        proc.send_rpc_and_wait("initialize", init_params, "default")
            .await
            .map_err(|e| format!("{} initialize failed: {}", profile.binary_label, e.message))?;

        Ok(proc)
    }

    fn is_alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    async fn kill(&mut self) {
        let _ = self.child.start_kill();
        let _ = tokio::time::timeout(Duration::from_secs(2), self.child.wait()).await;
    }

    async fn write_json(&mut self, val: &Value) -> Result<(), String> {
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

    async fn reply_server_request(
        &mut self,
        id: &Value,
        method: &str,
        params: &Value,
        perm_mode: &str,
    ) -> Result<(), String> {
        let reply = if method == "session/request_permission" {
            let option_id = select_permission_option(params, perm_mode);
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

    async fn send_rpc_and_wait(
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
                        let msg = err
                            .get("message")
                            .and_then(Value::as_str)
                            .unwrap_or("JSON-RPC error")
                            .to_string();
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

    fn take_warm(&self, key: &AcpPoolKey) -> Option<AcpProcess> {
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

    fn return_warm(&self, key: AcpPoolKey, mut proc: AcpProcess) {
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

pub(crate) fn select_permission_option(params: &Value, perm_mode: &str) -> String {
    let options = params
        .get("options")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[]);

    let find_by_kind = |targets: &[&str]| -> Option<String> {
        for kind in targets {
            for opt in options {
                if opt.get("kind").and_then(Value::as_str) == Some(*kind) {
                    if let Some(id) = opt.get("optionId").and_then(Value::as_str) {
                        if !id.is_empty() {
                            return Some(id.to_string());
                        }
                    }
                }
            }
        }
        None
    };

    let first_id = options
        .iter()
        .find_map(|o| o.get("optionId").and_then(Value::as_str))
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    match perm_mode {
        "plan" => find_by_kind(&["reject_once", "reject_always"])
            .or_else(|| {
                options.iter().find_map(|o| {
                    let id = o.get("optionId").and_then(Value::as_str)?;
                    id.contains("reject").then(|| id.to_string())
                })
            })
            .unwrap_or_else(|| "reject".to_string()),
        "bypassPermissions" => find_by_kind(&["allow_always", "allow_once"])
            .or(first_id)
            .unwrap_or_else(|| "approve_once".to_string()),
        _ => find_by_kind(&["allow_once", "allow_always"])
            .or(first_id)
            .unwrap_or_else(|| "approve_once".to_string()),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ResolvedModeAction {
    SetConfigOption(String),
    SetMode(String),
}

pub(crate) fn resolve_acp_mode_action(
    session_val: &Value,
    perm_mode: &str,
) -> Option<ResolvedModeAction> {
    let preferred_candidates: &[&str] = match perm_mode {
        "plan" => &["plan"],
        "acceptEdits" => &["autoEdit", "auto_edit", "auto"],
        "bypassPermissions" => &["yolo", "auto"],
        _ => return None,
    };

    if let Some(configs) = session_val.get("configOptions").and_then(Value::as_array) {
        for cfg in configs {
            if cfg.get("id").and_then(Value::as_str) == Some("mode") {
                if let Some(opts) = cfg.get("options").and_then(Value::as_array) {
                    for cand in preferred_candidates {
                        if opts.iter().any(|o| o.get("value").and_then(Value::as_str) == Some(*cand))
                        {
                            return Some(ResolvedModeAction::SetConfigOption((*cand).to_string()));
                        }
                    }
                }
            }
        }
    }

    if let Some(modes) = session_val
        .pointer("/modes/availableModes")
        .and_then(Value::as_array)
    {
        for cand in preferred_candidates {
            if modes.iter().any(|m| m.get("id").and_then(Value::as_str) == Some(*cand)) {
                return Some(ResolvedModeAction::SetMode((*cand).to_string()));
            }
        }
    }

    None
}

fn format_raw_value_preview(val: &Value) -> String {
    if let Some(obj) = val.as_object() {
        for key in ["command", "path", "file_path", "pattern", "query", "url"] {
            if let Some(s) = obj.get(key).and_then(Value::as_str) {
                let trimmed = s.trim();
                if !trimmed.is_empty() {
                    return preview_json(&Value::String(trimmed.to_string()), 180);
                }
            }
        }
    }
    if let Some(s) = val.as_str() {
        let trimmed = s.trim();
        if trimmed.is_empty() {
            return String::new();
        }
        if let Ok(parsed) = serde_json::from_str::<Value>(trimmed) {
            if parsed.is_object() {
                return format_raw_value_preview(&parsed);
            }
        }
        return preview_json(&Value::String(trimmed.to_string()), 180);
    }
    preview_json(val, 180)
}

fn extract_acp_content_array(update: &Value) -> String {
    let Some(items) = update.get("content").and_then(Value::as_array) else {
        return String::new();
    };
    let mut parts: Vec<String> = Vec::new();
    for item in items {
        let txt = item
            .get("content")
            .and_then(|c| c.get("text"))
            .and_then(Value::as_str)
            .or_else(|| item.get("text").and_then(Value::as_str));
        if let Some(t) = txt {
            let trimmed = t.trim();
            if !trimmed.is_empty() {
                parts.push(trimmed.to_string());
            }
        }
    }
    if parts.is_empty() {
        String::new()
    } else {
        format_raw_value_preview(&Value::String(parts.join("\n")))
    }
}

fn extract_acp_locations_preview(update: &Value) -> String {
    let Some(locs) = update.get("locations").and_then(Value::as_array) else {
        return String::new();
    };
    let paths: Vec<&str> = locs
        .iter()
        .filter_map(|l| l.get("path").and_then(Value::as_str))
        .filter(|s| !s.is_empty())
        .take(3)
        .collect();
    if paths.is_empty() {
        String::new()
    } else {
        preview_json(&Value::String(paths.join(", ")), 180)
    }
}

pub(crate) fn extract_acp_content_preview(update: &Value, prefer_output: bool) -> String {
    let primary = if prefer_output {
        update.get("rawOutput")
    } else {
        update.get("rawInput")
    };
    if let Some(val) = primary {
        if !val.is_null() {
            let p = format_raw_value_preview(val);
            if !p.is_empty() {
                return p;
            }
        }
    }
    let content_preview = extract_acp_content_array(update);
    if !content_preview.is_empty() {
        return content_preview;
    }
    if !prefer_output {
        return extract_acp_locations_preview(update);
    }
    String::new()
}

#[derive(Debug, Default)]
pub struct AcpTurnTrackState {
    pub external_session_id: Option<String>,
    pub tool_names: FxHashMap<String, String>,
    pub input_tokens: u64,
    pub output_tokens: u64,
}

pub fn translate_acp_session_update(
    params: &Value,
    state: &mut AcpTurnTrackState,
) -> Vec<CliStreamEvent> {
    let mut out = Vec::new();
    if let Some(sid) = params.get("sessionId").and_then(Value::as_str) {
        if !sid.is_empty() {
            state.external_session_id = Some(sid.to_string());
        }
    }

    let Some(update) = params.get("update") else {
        return out;
    };
    let kind = update
        .get("sessionUpdate")
        .and_then(Value::as_str)
        .unwrap_or("");

    match kind {
        "agent_thought_chunk" => {
            if let Some(text) = update
                .get("content")
                .and_then(|c| c.get("text"))
                .and_then(Value::as_str)
            {
                if !text.is_empty() {
                    out.push(CliStreamEvent::Thinking {
                        delta: text.to_string(),
                    });
                }
            }
        }
        "agent_message_chunk" => {
            if let Some(text) = update
                .get("content")
                .and_then(|c| c.get("text"))
                .and_then(Value::as_str)
            {
                if !text.is_empty() {
                    out.push(CliStreamEvent::Delta {
                        delta: text.to_string(),
                    });
                }
            }
        }
        "tool_call" => {
            let id = update
                .get("toolCallId")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .unwrap_or("acp_tool")
                .to_string();
            let title = update
                .get("title")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("tool")
                .to_string();
            state.tool_names.insert(id.clone(), title.clone());
            let input_preview = extract_acp_content_preview(update, false);
            out.push(CliStreamEvent::ToolCall {
                tool_call_id: id,
                tool_name: title,
                input_preview,
            });
        }
        "tool_call_update" => {
            let id = update
                .get("toolCallId")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .unwrap_or("acp_tool")
                .to_string();
            let raw_title = update
                .get("title")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            if let Some(ref t) = raw_title {
                state.tool_names.insert(id.clone(), t.clone());
            }
            let tool_name = state
                .tool_names
                .get(&id)
                .cloned()
                .unwrap_or_else(|| "tool".to_string());
            let status = update
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or("");
            if status == "completed" || status == "failed" {
                let output_preview = extract_acp_content_preview(update, true);
                out.push(CliStreamEvent::ToolResult {
                    tool_call_id: id,
                    tool_name,
                    output_preview,
                    is_error: status == "failed",
                });
            } else {
                let input_preview = extract_acp_content_preview(update, false);
                if raw_title.is_some() || !input_preview.is_empty() {
                    out.push(CliStreamEvent::ToolCall {
                        tool_call_id: id,
                        tool_name,
                        input_preview,
                    });
                }
            }
        }
        "plan" => {
            if let Some(entries) = update.get("entries").and_then(Value::as_array) {
                let items: Vec<String> = entries
                    .iter()
                    .enumerate()
                    .filter_map(|(idx, e)| {
                        let content = e
                            .get("content")
                            .and_then(Value::as_str)
                            .map(str::trim)
                            .filter(|s| !s.is_empty())?;
                        Some(format!("{}. {}", idx + 1, content))
                    })
                    .take(6)
                    .collect();
                if !items.is_empty() {
                    out.push(CliStreamEvent::Thinking {
                        delta: format!("\n[Plan] {}\n", items.join(" | ")),
                    });
                }
            }
        }
        "usage_update" => {
            if let Some(used) = update.get("used").and_then(Value::as_u64) {
                if used > 0 && state.input_tokens == 0 {
                    state.input_tokens = used;
                }
            }
        }
        "available_commands_update"
        | "session_info_update"
        | "current_mode_update"
        | "config_option_update" => {}
        _ => {}
    }

    out
}

pub enum AcpRunOutcome {
    Finished,
    FallbackToExec(String),
}

enum ModelConfigAction {
    SetConfigOption(String),
    SetModel(String),
}

fn find_model_config_action(
    session_val: &Value,
    requested_model: &str,
) -> Option<ModelConfigAction> {
    if let Some(configs) = session_val.get("configOptions").and_then(Value::as_array) {
        for cfg in configs {
            if cfg.get("id").and_then(Value::as_str) == Some("model") {
                if let Some(opts) = cfg.get("options").and_then(Value::as_array) {
                    for opt in opts {
                        let value = opt.get("value").and_then(Value::as_str).unwrap_or("");
                        let name = opt.get("name").and_then(Value::as_str).unwrap_or("");
                        if value == requested_model || (!value.is_empty() && name == requested_model)
                        {
                            return Some(ModelConfigAction::SetConfigOption(value.to_string()));
                        }
                    }
                }
            }
        }
    }

    if let Some(models) = session_val
        .pointer("/models/availableModels")
        .and_then(Value::as_array)
    {
        for m in models {
            let id = m.get("modelId").and_then(Value::as_str).unwrap_or("");
            let name = m.get("name").and_then(Value::as_str).unwrap_or("");
            if id == requested_model || (!id.is_empty() && name == requested_model) {
                return Some(ModelConfigAction::SetModel(id.to_string()));
            }
        }
    }

    None
}

pub async fn run_acp_turn(
    profile: AcpPeerProfile,
    req: &CliTurnStreamRequest,
    canonical_cwd: &Path,
    turn_id: &str,
    active_turns: &Arc<ActiveCliTurns>,
    cancel_rx: &mut oneshot::Receiver<()>,
    tx: &mpsc::Sender<Result<Event, Infallible>>,
    started: Instant,
) -> AcpRunOutcome {
    let resolved_bin = req
        .binary_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| {
            find_binary_candidates(profile.binary_candidates)
                .unwrap_or_else(|| profile.binary_candidates[0].to_string())
        });

    let base_env: BTreeMap<String, String> = std::env::vars().collect();
    let child_env = build_cli_env_for_request(
        profile.canonical_kind,
        req.credential_mode,
        req.base_url.as_deref(),
        req.api_key.as_deref(),
        req.model.as_deref(),
        &base_env,
    );
    let pool_key = AcpPoolKey::from_req(profile.canonical_kind, canonical_cwd, &resolved_bin, req);

    let mut proc = match active_turns.acp_pool.take_warm(&pool_key) {
        Some(p) => p,
        None => match AcpProcess::spawn(profile, &resolved_bin, canonical_cwd, &child_env).await {
            Ok(p) => p,
            Err(reason) => return AcpRunOutcome::FallbackToExec(reason),
        },
    };

    let perm = req
        .permission_mode
        .as_deref()
        .map(str::trim)
        .unwrap_or("default");
    let cwd_str = canonical_cwd.to_string_lossy().into_owned();
    let model = req
        .model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let resume = req
        .resume_session_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let session_res = if let Some(sid) = resume {
        match proc
            .send_rpc_and_wait(
                "session/resume",
                json!({
                    "sessionId": sid,
                    "cwd": cwd_str,
                    "mcpServers": []
                }),
                perm,
            )
            .await
        {
            Ok(v) => Ok(v),
            Err(e) if e.is_auth_required() => Err(e),
            Err(_) => {
                proc.send_rpc_and_wait(
                    "session/new",
                    json!({
                        "cwd": cwd_str,
                        "mcpServers": []
                    }),
                    perm,
                )
                .await
            }
        }
    } else {
        proc.send_rpc_and_wait(
            "session/new",
            json!({
                "cwd": cwd_str,
                "mcpServers": []
            }),
            perm,
        )
        .await
    };

    let session_val = match session_res {
        Ok(v) => v,
        Err(rpc_err) => {
            let stderr_text = proc.stderr_tail.lock().clone();
            proc.kill().await;
            if rpc_err.is_auth_required() {
                active_turns.remove(turn_id);
                let _ = tx
                    .send(to_sse_event(&CliStreamEvent::Error {
                        message: classify_cli_error(profile.canonical_kind, &rpc_err.message, 1),
                        exit_code: 1,
                        stderr: stderr_text,
                    }))
                    .await;
                return AcpRunOutcome::Finished;
            }
            return AcpRunOutcome::FallbackToExec(format!(
                "{} session start failed: {}",
                profile.binary_label, rpc_err.message
            ));
        }
    };

    let session_id = session_val
        .get("sessionId")
        .and_then(Value::as_str)
        .map(str::to_string)
        .or_else(|| resume.map(str::to_string));

    let Some(session_id) = session_id else {
        proc.kill().await;
        return AcpRunOutcome::FallbackToExec(format!(
            "{} session/new did not return sessionId",
            profile.binary_label
        ));
    };

    match resolve_acp_mode_action(&session_val, perm) {
        Some(ResolvedModeAction::SetConfigOption(val)) => {
            let _ = proc
                .send_rpc_and_wait(
                    "session/set_config_option",
                    json!({
                        "sessionId": session_id,
                        "configId": "mode",
                        "value": val
                    }),
                    perm,
                )
                .await;
        }
        Some(ResolvedModeAction::SetMode(mode_id)) => {
            let _ = proc
                .send_rpc_and_wait(
                    "session/set_mode",
                    json!({
                        "sessionId": session_id,
                        "modeId": mode_id
                    }),
                    perm,
                )
                .await;
        }
        None => {}
    }

    if req.credential_mode == CliCredentialMode::Native {
        if let Some(m) = model {
            match find_model_config_action(&session_val, m) {
                Some(ModelConfigAction::SetConfigOption(val)) => {
                    let _ = proc
                        .send_rpc_and_wait(
                            "session/set_config_option",
                            json!({
                                "sessionId": session_id,
                                "configId": "model",
                                "value": val
                            }),
                            perm,
                        )
                        .await;
                }
                Some(ModelConfigAction::SetModel(model_id)) => {
                    let _ = proc
                        .send_rpc_and_wait(
                            "session/set_model",
                            json!({
                                "sessionId": session_id,
                                "modelId": model_id
                            }),
                            perm,
                        )
                        .await;
                }
                None => {}
            }
        }
    }

    if tx
        .send(to_sse_event(&CliStreamEvent::Start {
            turn_id: turn_id.to_string(),
            harness: profile.canonical_kind.to_string(),
            binary: profile.binary_label.to_string(),
            cwd: cwd_str,
            pid: proc.pid,
        }))
        .await
        .is_err()
    {
        let _ = proc
            .write_json(&json!({
                "jsonrpc": "2.0",
                "method": "session/cancel",
                "params": { "sessionId": session_id }
            }))
            .await;
        proc.kill().await;
        active_turns.remove(turn_id);
        return AcpRunOutcome::Finished;
    }

    let prompt_req_id = proc.next_id;
    proc.next_id += 1;
    if let Err(err) = proc
        .write_json(&json!({
            "jsonrpc": "2.0",
            "id": prompt_req_id,
            "method": "session/prompt",
            "params": {
                "sessionId": session_id,
                "prompt": [{ "type": "text", "text": req.prompt }]
            }
        }))
        .await
    {
        proc.kill().await;
        active_turns.remove(turn_id);
        let _ = tx
            .send(to_sse_event(&CliStreamEvent::Error {
                message: err,
                exit_code: 1,
                stderr: String::new(),
            }))
            .await;
        return AcpRunOutcome::Finished;
    }

    let mut track = AcpTurnTrackState {
        external_session_id: Some(session_id.clone()),
        ..Default::default()
    };
    let mut accumulated_text = String::new();
    let mut cancelled = false;
    let mut clean_finish = false;
    let mut turn_error: Option<String> = None;

    let guard_cfg = TurnGuardConfig::from_env();
    let mut stall_deadline = tokio::time::Instant::now() + guard_cfg.stall_timeout;
    let mut loop_detector = ToolLoopDetector::new(guard_cfg.max_identical_tool_calls);

    loop {
        tokio::select! {
            _ = &mut *cancel_rx => {
                cancelled = true;
                let _ = proc
                    .write_json(&json!({
                        "jsonrpc": "2.0",
                        "method": "session/cancel",
                        "params": { "sessionId": session_id }
                    }))
                    .await;
                break;
            }
            _ = tokio::time::sleep_until(stall_deadline) => {
                turn_error = Some(format_turn_stall_error(
                    profile.canonical_kind,
                    guard_cfg.stall_timeout.as_secs(),
                ));
                let _ = proc
                    .write_json(&json!({
                        "jsonrpc": "2.0",
                        "method": "session/cancel",
                        "params": { "sessionId": session_id }
                    }))
                    .await;
                break;
            }
            line_res = proc.stdout_lines.next_line() => {
                match line_res {
                    Ok(Some(line)) => {
                        let trimmed = line.trim();
                        if trimmed.is_empty() {
                            continue;
                        }
                        stall_deadline = tokio::time::Instant::now() + guard_cfg.stall_timeout;
                        let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                            continue;
                        };

                        if val.get("id").and_then(Value::as_u64) == Some(prompt_req_id)
                            && val.get("method").is_none()
                        {
                            if let Some(err) = val.get("error") {
                                let msg = err
                                    .get("message")
                                    .and_then(Value::as_str)
                                    .unwrap_or("ACP prompt error");
                                turn_error = Some(classify_cli_error(profile.canonical_kind, msg, 1));
                            } else {
                                if let Some(u) = val.pointer("/result/usage") {
                                    if let Some(it) = u.get("inputTokens").and_then(Value::as_u64) {
                                        if it > 0 {
                                            track.input_tokens = it;
                                        }
                                    }
                                    if let Some(ot) = u.get("outputTokens").and_then(Value::as_u64) {
                                        if ot > 0 {
                                            track.output_tokens = ot;
                                        }
                                    }
                                }
                                clean_finish = true;
                            }
                            break;
                        }

                        if let (Some(srv_id), Some(srv_method)) =
                            (val.get("id"), val.get("method").and_then(Value::as_str))
                        {
                            let srv_params = val.get("params").unwrap_or(&Value::Null);
                            if proc
                                .reply_server_request(srv_id, srv_method, srv_params, perm)
                                .await
                                .is_err()
                            {
                                break;
                            }
                            continue;
                        }

                        if val.get("method").and_then(Value::as_str) == Some("session/update") {
                            let params = val.get("params").unwrap_or(&Value::Null);
                            for ev in translate_acp_session_update(params, &mut track) {
                                if let Some(tripped) = loop_detector.observe(&ev) {
                                    turn_error = Some(format_tool_loop_error(profile.canonical_kind, &tripped));
                                    let _ = proc
                                        .write_json(&json!({
                                            "jsonrpc": "2.0",
                                            "method": "session/cancel",
                                            "params": { "sessionId": session_id }
                                        }))
                                        .await;
                                    break;
                                }
                                if let CliStreamEvent::Delta { ref delta } = ev {
                                    accumulated_text.push_str(delta);
                                }
                                if tx.send(to_sse_event(&ev)).await.is_err() {
                                    cancelled = true;
                                    let _ = proc
                                        .write_json(&json!({
                                            "jsonrpc": "2.0",
                                            "method": "session/cancel",
                                            "params": { "sessionId": session_id }
                                        }))
                                        .await;
                                    break;
                                }
                            }
                            if cancelled || turn_error.is_some() {
                                break;
                            }
                        }
                    }
                    Ok(None) | Err(_) => {
                        if !clean_finish && turn_error.is_none() {
                            turn_error = Some(format!(
                                "{} exited unexpectedly before completing the turn",
                                profile.binary_label
                            ));
                        }
                        break;
                    }
                }
            }
        }
    }

    active_turns.remove(turn_id);
    let stderr_text = proc.stderr_tail.lock().clone();

    if clean_finish && !cancelled && turn_error.is_none() {
        active_turns.acp_pool.return_warm(pool_key, proc);
    } else {
        proc.kill().await;
    }

    let duration_ms = started.elapsed().as_millis() as u64;
    let mut input_tokens = track.input_tokens;
    let mut output_tokens = track.output_tokens;
    if input_tokens == 0 {
        input_tokens = (req.prompt.len() / 4).max(1) as u64;
    }
    if output_tokens == 0 && !accumulated_text.is_empty() {
        output_tokens = (accumulated_text.len() / 4).max(1) as u64;
    }

    if cancelled {
        let _ = tx
            .send(to_sse_event(&CliStreamEvent::Done {
                turn_id: turn_id.to_string(),
                harness: profile.canonical_kind.to_string(),
                final_text: if accumulated_text.is_empty() {
                    "[CLI turn cancelled]".to_string()
                } else {
                    accumulated_text
                },
                external_session_id: track.external_session_id,
                input_tokens,
                output_tokens,
                duration_ms,
                exit_code: 0,
            }))
            .await;
        return AcpRunOutcome::Finished;
    }

    if let Some(err_msg) = turn_error {
        if accumulated_text.trim().is_empty()
            || err_msg.starts_with("[CLI_TURN_STALLED]")
            || err_msg.starts_with("[CLI_TOOL_LOOP_DETECTED]")
        {
            let _ = tx
                .send(to_sse_event(&CliStreamEvent::Error {
                    message: err_msg,
                    exit_code: 1,
                    stderr: stderr_text,
                }))
                .await;
            return AcpRunOutcome::Finished;
        }
    }

    if accumulated_text.trim().is_empty() {
        let msg = format_empty_cli_output_error(profile.canonical_kind, &stderr_text, 0);
        let _ = tx
            .send(to_sse_event(&CliStreamEvent::Error {
                message: msg,
                exit_code: 0,
                stderr: stderr_text,
            }))
            .await;
        return AcpRunOutcome::Finished;
    }

    let _ = tx
        .send(to_sse_event(&CliStreamEvent::Done {
            turn_id: turn_id.to_string(),
            harness: profile.canonical_kind.to_string(),
            final_text: accumulated_text,
            external_session_id: track.external_session_id,
            input_tokens,
            output_tokens,
            duration_ms,
            exit_code: 0,
        }))
        .await;
    AcpRunOutcome::Finished
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn acp_profile_maps_all_six_acp_cli_peers() {
        assert_eq!(acp_profile_for_harness("kimi-code").unwrap().acp_args, &["acp"]);
        assert_eq!(acp_profile_for_harness("opencode").unwrap().acp_args, &["acp"]);
        assert_eq!(
            acp_profile_for_harness("gemini-cli").unwrap().acp_args,
            &["--acp", "--skip-trust"]
        );
        assert_eq!(acp_profile_for_harness("qoder").unwrap().acp_args, &["--acp"]);
        assert_eq!(acp_profile_for_harness("qwen-code").unwrap().acp_args, &["--acp"]);
        assert_eq!(
            acp_profile_for_harness("iflow").unwrap().acp_args,
            &["--experimental-acp"]
        );
        assert!(acp_profile_for_harness("codex").is_none());
        assert!(acp_profile_for_harness("cursor-agent").is_none());
    }

    #[test]
    fn resolves_mode_ids_for_kimi_and_gemini_modes() {
        let kimi_session = json!({
            "configOptions": [{
                "id": "mode",
                "options": [
                    { "value": "default" },
                    { "value": "plan" },
                    { "value": "auto" },
                    { "value": "yolo" }
                ]
            }]
        });
        assert_eq!(
            resolve_acp_mode_action(&kimi_session, "plan"),
            Some(ResolvedModeAction::SetConfigOption("plan".into()))
        );
        assert_eq!(
            resolve_acp_mode_action(&kimi_session, "acceptEdits"),
            Some(ResolvedModeAction::SetConfigOption("auto".into()))
        );
        assert_eq!(
            resolve_acp_mode_action(&kimi_session, "bypassPermissions"),
            Some(ResolvedModeAction::SetConfigOption("yolo".into()))
        );
        assert_eq!(resolve_acp_mode_action(&kimi_session, "default"), None);

        let gemini_session = json!({
            "modes": {
                "availableModes": [
                    { "id": "default" },
                    { "id": "autoEdit" },
                    { "id": "yolo" },
                    { "id": "plan" }
                ]
            }
        });
        assert_eq!(
            resolve_acp_mode_action(&gemini_session, "acceptEdits"),
            Some(ResolvedModeAction::SetMode("autoEdit".into()))
        );
        assert_eq!(
            resolve_acp_mode_action(&gemini_session, "plan"),
            Some(ResolvedModeAction::SetMode("plan".into()))
        );
    }

    #[test]
    fn translates_acp_streaming_thought_tools_plan_and_chunks() {
        let mut st = AcpTurnTrackState::default();

        assert!(translate_acp_session_update(
            &json!({
                "sessionId": "session_1",
                "update": { "sessionUpdate": "available_commands_update", "availableCommands": [] }
            }),
            &mut st
        )
        .is_empty());
        assert_eq!(st.external_session_id.as_deref(), Some("session_1"));

        let th = translate_acp_session_update(
            &json!({
                "sessionId": "session_1",
                "update": {
                    "sessionUpdate": "agent_thought_chunk",
                    "content": { "type": "text", "text": "Let me inspect files." }
                }
            }),
            &mut st,
        );
        assert_eq!(
            th,
            vec![CliStreamEvent::Thinking {
                delta: "Let me inspect files.".into()
            }]
        );

        let pl = translate_acp_session_update(
            &json!({
                "sessionId": "session_1",
                "update": {
                    "sessionUpdate": "plan",
                    "entries": [
                        { "content": "List directory" },
                        { "content": "Summarize modules" }
                    ]
                }
            }),
            &mut st,
        );
        assert!(matches!(
            pl.first(),
            Some(CliStreamEvent::Thinking { delta }) if delta.contains("1. List directory")
        ));

        let tc1 = translate_acp_session_update(
            &json!({
                "sessionId": "session_1",
                "update": {
                    "sessionUpdate": "tool_call",
                    "toolCallId": "0:call_1",
                    "title": "Bash",
                    "kind": "execute",
                    "status": "pending",
                    "content": [{"type": "content", "content": {"type": "text", "text": "{\"command\":\"ls -A\"}"}}]
                }
            }),
            &mut st,
        );
        assert_eq!(
            tc1,
            vec![CliStreamEvent::ToolCall {
                tool_call_id: "0:call_1".into(),
                tool_name: "Bash".into(),
                input_preview: "ls -A".into(),
            }]
        );

        let tc2 = translate_acp_session_update(
            &json!({
                "sessionId": "session_1",
                "update": {
                    "sessionUpdate": "tool_call_update",
                    "toolCallId": "0:call_1",
                    "title": "Running: ls -A",
                    "status": "in_progress",
                    "rawInput": { "command": "ls -A" }
                }
            }),
            &mut st,
        );
        assert_eq!(
            tc2,
            vec![CliStreamEvent::ToolCall {
                tool_call_id: "0:call_1".into(),
                tool_name: "Running: ls -A".into(),
                input_preview: "ls -A".into(),
            }]
        );

        let tr_ok = translate_acp_session_update(
            &json!({
                "sessionId": "session_1",
                "update": {
                    "sessionUpdate": "tool_call_update",
                    "toolCallId": "0:call_1",
                    "status": "completed",
                    "content": [{"type": "content", "content": {"type": "text", "text": "Cargo.toml\nsrc"}}]
                }
            }),
            &mut st,
        );
        assert_eq!(
            tr_ok,
            vec![CliStreamEvent::ToolResult {
                tool_call_id: "0:call_1".into(),
                tool_name: "Running: ls -A".into(),
                output_preview: "Cargo.toml\nsrc".into(),
                is_error: false,
            }]
        );

        let tr_err = translate_acp_session_update(
            &json!({
                "sessionId": "session_1",
                "update": {
                    "sessionUpdate": "tool_call_update",
                    "toolCallId": "0:call_2",
                    "title": "ReadFile",
                    "status": "failed",
                    "rawOutput": "No such file"
                }
            }),
            &mut st,
        );
        assert_eq!(
            tr_err,
            vec![CliStreamEvent::ToolResult {
                tool_call_id: "0:call_2".into(),
                tool_name: "ReadFile".into(),
                output_preview: "No such file".into(),
                is_error: true,
            }]
        );

        let msg = translate_acp_session_update(
            &json!({
                "sessionId": "session_1",
                "update": {
                    "sessionUpdate": "agent_message_chunk",
                    "content": { "type": "text", "text": "Done!" }
                }
            }),
            &mut st,
        );
        assert_eq!(
            msg,
            vec![CliStreamEvent::Delta {
                delta: "Done!".into()
            }]
        );
    }

    #[test]
    fn selects_permission_options_by_mode() {
        let params = json!({
            "options": [
                { "optionId": "approve_once", "name": "Approve once", "kind": "allow_once" },
                { "optionId": "approve_always", "name": "Approve always", "kind": "allow_always" },
                { "optionId": "reject", "name": "Reject", "kind": "reject_once" }
            ]
        });
        assert_eq!(select_permission_option(&params, "default"), "approve_once");
        assert_eq!(select_permission_option(&params, "acceptEdits"), "approve_once");
        assert_eq!(
            select_permission_option(&params, "bypassPermissions"),
            "approve_always"
        );
        assert_eq!(select_permission_option(&params, "plan"), "reject");
    }
}
