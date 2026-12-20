use std::collections::{BTreeMap, HashSet};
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
    build_cli_env, classify_cli_error, codex_custom_provider_config_args, find_binary_candidates,
    normalize_openai_v1_base_url, prepare_cli_prompt_and_images, preview_json, to_sse_event,
    ActiveCliTurns, CliCredentialMode, CliStreamEvent, CliTurnStreamRequest,
};
use crate::permission_gate::{
    assess_permission_risk, build_permission_fingerprint, now_millis,
    should_prompt_interactively, PendingPermissionRequest, PermissionDecision, PermissionOption,
    PromptDecision,
};
use crate::turn_guard::{
    format_tool_loop_error, format_turn_stall_error, PoolStats, ToolLoopDetector, TurnGuardConfig,
    WarmPoolEntry,
};

const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(15);
const WARM_POOL_TTL: Duration = Duration::from_secs(180);
const MAX_WARM_PER_KEY: usize = 2;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct CodexPoolKey {
    pub cwd: String,
    pub binary: String,
    pub mode_tag: &'static str,
    pub base_url: Option<String>,
    pub api_key: Option<String>,
}

impl CodexPoolKey {
    fn from_req(cwd: &Path, binary: &str, req: &CliTurnStreamRequest) -> Self {
        let mode_tag = match req.credential_mode {
            CliCredentialMode::Native => "native",
            CliCredentialMode::Bridge => "bridge",
            CliCredentialMode::Custom => "custom",
        };
        let normalized_base_url = if req.credential_mode == CliCredentialMode::Native {
            req.base_url
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
        } else {
            normalize_openai_v1_base_url(req.base_url.as_deref())
        };
        Self {
            cwd: cwd.to_string_lossy().into_owned(),
            binary: binary.to_string(),
            mode_tag,
            base_url: normalized_base_url,
            api_key: req
                .api_key
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string),
        }
    }
}

pub struct CodexAppServerProcess {
    child: Child,
    pub pid: u32,
    stdin: ChildStdin,
    stdout_lines: Lines<BufReader<ChildStdout>>,
    next_id: u64,
    stderr_tail: Arc<Mutex<String>>,
}

impl CodexAppServerProcess {
    async fn spawn(
        binary: &str,
        cwd: &Path,
        child_env: &BTreeMap<String, String>,
        extra_args: &[String],
    ) -> Result<Self, String> {
        let mut cmd = Command::new(binary);
        cmd.arg("app-server")
            .args(extra_args)
            .current_dir(cwd)
            .env_clear()
            .envs(child_env)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to launch 'codex app-server': {e}"))?;

        let pid = child.id().unwrap_or(0);
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "codex app-server missing stdin pipe".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "codex app-server missing stdout pipe".to_string())?;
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
        };

        // JSON-RPC initialize handshake
        let init_params = json!({
            "clientInfo": {
                "name": "mateone",
                "title": "MateOne",
                "version": "0.2.0"
            },
            "capabilities": {
                "experimentalApi": true
            }
        });
        proc.send_rpc_and_wait("initialize", init_params, "decline", None)
            .await
            .map_err(|e| format!("codex app-server initialize failed: {e}"))?;

        // Send initialized notification for strict JSON-RPC servers
        let _ = proc
            .write_json(&json!({
                "jsonrpc": "2.0",
                "method": "initialized",
                "params": {}
            }))
            .await;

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
            .map_err(|e| format!("codex app-server stdin write failed: {e}"))?;
        self.stdin
            .flush()
            .await
            .map_err(|e| format!("codex app-server stdin flush failed: {e}"))?;
        Ok(())
    }

    async fn reply_server_request(
        &mut self,
        id: &Value,
        method: &str,
        params: &Value,
        approval_decision: &str,
    ) -> Result<(), String> {
        let reply = match method {
            "item/commandExecution/requestApproval" | "item/fileChange/requestApproval" => {
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": { "decision": approval_decision }
                })
            }
            "item/permissions/requestApproval" => {
                let perms = if approval_decision == "decline" {
                    json!({})
                } else {
                    params.get("permissions").cloned().unwrap_or_else(|| json!({}))
                };
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": { "permissions": perms, "scope": "turn" }
                })
            }
            "item/tool/requestUserInput" => {
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": { "answers": {} }
                })
            }
            _ => {
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "error": {
                        "code": -32601,
                        "message": format!("Unsupported server request: {method}")
                    }
                })
            }
        };
        self.write_json(&reply).await
    }

    async fn send_rpc_and_wait(
        &mut self,
        method: &str,
        params: Value,
        approval_decision: &str,
        mut early_events: Option<&mut Vec<Value>>,
    ) -> Result<Value, String> {
        let req_id = self.next_id;
        self.next_id += 1;

        self.write_json(&json!({
            "jsonrpc": "2.0",
            "id": req_id,
            "method": method,
            "params": params
        }))
        .await?;

        let wait_fut = async {
            loop {
                let line = self
                    .stdout_lines
                    .next_line()
                    .await
                    .map_err(|e| format!("codex app-server stdout read error: {e}"))?
                    .ok_or_else(|| "codex app-server closed stdout unexpectedly".to_string())?;
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                    continue;
                };

                // Check server request (has both id and method)
                if let (Some(srv_id), Some(srv_method)) =
                    (val.get("id"), val.get("method").and_then(Value::as_str))
                {
                    let srv_params = val.get("params").unwrap_or(&Value::Null);
                    self.reply_server_request(srv_id, srv_method, srv_params, approval_decision)
                        .await?;
                    continue;
                }

                // Check response matching req_id
                if val.get("id").and_then(Value::as_u64) == Some(req_id) {
                    if let Some(err) = val.get("error") {
                        let msg = err
                            .get("message")
                            .and_then(Value::as_str)
                            .unwrap_or("JSON-RPC error");
                        return Err(msg.to_string());
                    }
                    return Ok(val.get("result").cloned().unwrap_or(Value::Null));
                }

                // Notification arrived while waiting for RPC response
                if let Some(buf) = early_events.as_deref_mut() {
                    buf.push(val);
                }
            }
        };

        tokio::time::timeout(HANDSHAKE_TIMEOUT, wait_fut)
            .await
            .map_err(|_| format!("codex app-server '{method}' timed out"))?
    }
}

struct PooledCodex {
    proc: CodexAppServerProcess,
    returned_at: Instant,
}

#[derive(Default)]
pub struct CodexAppServerPool {
    idle: Mutex<FxHashMap<CodexPoolKey, Vec<PooledCodex>>>,
    evicted_total: AtomicU64,
}

impl CodexAppServerPool {
    pub fn new() -> Self {
        Self::default()
    }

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
                    harness: "codex".to_string(),
                    cwd: key.cwd.clone(),
                    pid: entry.proc.pid,
                    idle_secs: entry.returned_at.elapsed().as_secs(),
                });
            }
        }
        out
    }

    pub async fn evict_expired(&self) -> usize {
        let mut stale: Vec<CodexAppServerProcess> = Vec::new();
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

    pub async fn shutdown_all(&self) -> usize {
        let all: Vec<CodexAppServerProcess> = {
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

    fn take_warm(&self, key: &CodexPoolKey) -> Option<CodexAppServerProcess> {
        let mut stale: Vec<CodexAppServerProcess> = Vec::new();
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

    fn return_warm(&self, key: CodexPoolKey, mut proc: CodexAppServerProcess) {
        if !proc.is_alive() {
            return;
        }
        let mut evicted: Vec<CodexAppServerProcess> = Vec::new();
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
            list.push(PooledCodex {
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

#[derive(Debug, Default)]
pub struct CodexTurnTrackState {
    pub streamed_message_ids: HashSet<String>,
    pub has_reasoning: bool,
    pub turn_completed: bool,
    pub turn_error: Option<String>,
    pub external_session_id: Option<String>,
    pub resolved_model: Option<String>,
    pub input_tokens: u64,
    pub output_tokens: u64,
}

fn extract_codex_model(val: &Value) -> Option<String> {
    for ptr in ["/model", "/thread/model", "/turn/model", "/config/model"] {
        if let Some(s) = val.pointer(ptr).and_then(Value::as_str) {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

fn map_tool_item_name(item: &Value, item_type: &str) -> String {
    item.get("command")
        .or_else(|| item.get("tool"))
        .or_else(|| item.get("name"))
        .or_else(|| item.get("server"))
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .unwrap_or(item_type)
        .to_string()
}

fn is_tool_item_type(item_type: &str) -> bool {
    matches!(
        item_type,
        "commandExecution"
            | "command_execution"
            | "mcpToolCall"
            | "mcp_tool_call"
            | "fileChange"
            | "file_change"
            | "webSearch"
            | "web_search"
    )
}

fn extract_agent_message_text(item: &Value) -> String {
    if let Some(text) = item.get("text").and_then(Value::as_str) {
        if !text.is_empty() {
            return text.to_string();
        }
    }
    if let Some(parts) = item.get("content").and_then(Value::as_array) {
        let mut joined = String::new();
        for part in parts {
            if let Some(t) = part.get("text").and_then(Value::as_str) {
                joined.push_str(t);
            }
        }
        return joined;
    }
    String::new()
}

pub fn translate_codex_app_server_notification(
    method: &str,
    params: &Value,
    state: &mut CodexTurnTrackState,
) -> Vec<CliStreamEvent> {
    let mut out = Vec::new();
    match method {
        "thread/started" => {
            if let Some(m) = extract_codex_model(params) {
                state.resolved_model = Some(m);
            }
            if let Some(tid) = params
                .get("thread")
                .and_then(|t| t.get("id"))
                .and_then(Value::as_str)
            {
                if !tid.is_empty() {
                    state.external_session_id = Some(tid.to_string());
                }
            }
        }
        "item/agentMessage/delta" => {
            if let Some(item_id) = params.get("itemId").and_then(Value::as_str) {
                state.streamed_message_ids.insert(item_id.to_string());
            }
            if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                if !delta.is_empty() {
                    out.push(CliStreamEvent::Delta {
                        delta: delta.to_string(),
                    });
                }
            }
        }
        "item/reasoning/summaryTextDelta" | "item/reasoning/textDelta" => {
            if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                if !delta.is_empty() {
                    state.has_reasoning = true;
                    out.push(CliStreamEvent::Thinking {
                        delta: delta.to_string(),
                    });
                }
            }
        }
        "item/reasoning/summaryPartAdded" => {
            if state.has_reasoning {
                out.push(CliStreamEvent::Thinking {
                    delta: "\n".to_string(),
                });
            }
        }
        "item/started" => {
            if let Some(item) = params.get("item") {
                let itype = item.get("type").and_then(Value::as_str).unwrap_or("");
                if is_tool_item_type(itype) {
                    let iid = item
                        .get("id")
                        .and_then(Value::as_str)
                        .unwrap_or("codex_tool")
                        .to_string();
                    out.push(CliStreamEvent::ToolCall {
                        tool_call_id: iid,
                        tool_name: map_tool_item_name(item, itype),
                        input_preview: preview_json(item, 140),
                    });
                }
            }
        }
        "item/completed" => {
            if let Some(item) = params.get("item") {
                let itype = item.get("type").and_then(Value::as_str).unwrap_or("");
                let iid = item
                    .get("id")
                    .and_then(Value::as_str)
                    .unwrap_or("codex_item")
                    .to_string();
                if matches!(itype, "agentMessage" | "agent_message") {
                    if !state.streamed_message_ids.contains(&iid) {
                        let text = extract_agent_message_text(item);
                        if !text.is_empty() {
                            out.push(CliStreamEvent::Delta { delta: text });
                        }
                    }
                } else if is_tool_item_type(itype) {
                    let status = item.get("status").and_then(Value::as_str).unwrap_or("");
                    let exit_code = item.get("exitCode").or_else(|| item.get("exit_code")).and_then(Value::as_i64);
                    let is_error = status == "failed" || exit_code.is_some_and(|c| c != 0);
                    let output_preview = item
                        .get("aggregatedOutput")
                        .or_else(|| item.get("aggregated_output"))
                        .or_else(|| item.get("result"))
                        .or_else(|| item.get("error"))
                        .map(|v| preview_json(v, 180))
                        .unwrap_or_else(|| status.to_string());
                    out.push(CliStreamEvent::ToolResult {
                        tool_call_id: iid,
                        tool_name: map_tool_item_name(item, itype),
                        output_preview,
                        is_error,
                    });
                }
            }
        }
        "thread/tokenUsage/updated" => {
            if let Some(tu) = params.get("tokenUsage") {
                let usage = tu.get("last").or_else(|| tu.get("total"));
                if let Some(u) = usage {
                    if let Some(it) = u.get("inputTokens").and_then(Value::as_u64) {
                        if it > 0 {
                            state.input_tokens = it;
                        }
                    }
                    if let Some(ot) = u.get("outputTokens").and_then(Value::as_u64) {
                        if ot > 0 {
                            state.output_tokens = ot;
                        }
                    }
                    if state.input_tokens > 0 || state.output_tokens > 0 {
                        out.push(CliStreamEvent::UsageUpdate {
                            input_tokens: state.input_tokens,
                            output_tokens: state.output_tokens,
                        });
                    }
                }
            }
        }
        "turn/completed" => {
            state.turn_completed = true;
            if let Some(m) = extract_codex_model(params) {
                state.resolved_model = Some(m);
            }
            if let Some(turn) = params.get("turn") {
                let status = turn.get("status").and_then(Value::as_str).unwrap_or("completed");
                if status == "failed" {
                    let msg = turn
                        .get("error")
                        .and_then(|e| e.get("message"))
                        .and_then(Value::as_str)
                        .unwrap_or("Codex turn failed")
                        .to_string();
                    state.turn_error = Some(msg);
                }
            }
        }
        "error" => {
            let will_retry = params
                .get("willRetry")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            if !will_retry {
                let msg = params
                    .get("error")
                    .and_then(|e| e.get("message"))
                    .and_then(Value::as_str)
                    .unwrap_or("Codex transport error")
                    .to_string();
                state.turn_error = Some(msg);
            }
        }
        _ => {}
    }
    out
}

pub enum CodexRunOutcome {
    Finished,
    FallbackToExec(String),
}

fn sandbox_for_permission(perm: &str) -> (&'static str, &'static str) {
    match perm {
        "plan" => ("read-only", "decline"),
        "bypassPermissions" => ("danger-full-access", "accept"),
        _ => ("workspace-write", "accept"),
    }
}

pub async fn run_codex_app_server_turn(
    req: &CliTurnStreamRequest,
    canonical_cwd: &Path,
    turn_id: &str,
    active_turns: &Arc<ActiveCliTurns>,
    cancel_rx: &mut oneshot::Receiver<()>,
    tx: &mpsc::Sender<Result<Event, Infallible>>,
    started: Instant,
) -> CodexRunOutcome {
    let resolved_bin = req
        .binary_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| find_binary_candidates(&["codex"]).unwrap_or_else(|| "codex".to_string()));
    let base_env: BTreeMap<String, String> = std::env::vars().collect();
    let child_env = build_cli_env(
        "codex",
        req.credential_mode,
        req.base_url.as_deref(),
        req.api_key.as_deref(),
        &base_env,
    );
    let pool_key = CodexPoolKey::from_req(canonical_cwd, &resolved_bin, req);
    let extra_args = codex_custom_provider_config_args(req.credential_mode, req.base_url.as_deref());

    let mut proc = match active_turns.codex_pool.take_warm(&pool_key) {
        Some(p) => p,
        None => match CodexAppServerProcess::spawn(
            &resolved_bin,
            canonical_cwd,
            &child_env,
            &extra_args,
        )
        .await
        {
            Ok(p) => p,
            Err(reason) => return CodexRunOutcome::FallbackToExec(reason),
        },
    };

    let perm = req
        .permission_mode
        .as_deref()
        .map(str::trim)
        .unwrap_or("default");
    let (sandbox, approval_decision) = sandbox_for_permission(perm);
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

    let mut early_notifications = Vec::new();
    let mut track = CodexTurnTrackState::default();
    let mut resolved_model: Option<String> = None;

    let thread_res = if let Some(tid) = resume {
        let mut params = json!({
            "threadId": tid,
            "cwd": cwd_str,
            "approvalPolicy": "never",
            "sandbox": sandbox,
            "excludeTurns": true
        });
        if let Some(m) = model {
            params["model"] = json!(m);
        }
        match proc
            .send_rpc_and_wait(
                "thread/resume",
                params,
                approval_decision,
                Some(&mut early_notifications),
            )
            .await
        {
            Ok(res) => Ok(res),
            Err(_) => {
                let mut start_params = json!({
                    "cwd": cwd_str,
                    "approvalPolicy": "never",
                    "sandbox": sandbox
                });
                if let Some(m) = model {
                    start_params["model"] = json!(m);
                }
                proc.send_rpc_and_wait(
                    "thread/start",
                    start_params,
                    approval_decision,
                    Some(&mut early_notifications),
                )
                .await
            }
        }
    } else {
        let mut start_params = json!({
            "cwd": cwd_str,
            "approvalPolicy": "never",
            "sandbox": sandbox
        });
        if let Some(m) = model {
            start_params["model"] = json!(m);
        }
        proc.send_rpc_and_wait(
            "thread/start",
            start_params,
            approval_decision,
            Some(&mut early_notifications),
        )
        .await
    };

    let thread_val = match thread_res {
        Ok(v) => v,
        Err(reason) => {
            proc.kill().await;
            return CodexRunOutcome::FallbackToExec(format!(
                "codex app-server thread start failed: {reason}"
            ));
        }
    };

    let thread_id = thread_val
        .get("thread")
        .and_then(|t| t.get("id"))
        .and_then(Value::as_str)
        .map(str::to_string)
        .or_else(|| track.external_session_id.clone());

    let Some(thread_id) = thread_id else {
        proc.kill().await;
        return CodexRunOutcome::FallbackToExec(
            "codex app-server thread/start did not return thread.id".to_string(),
        );
    };
    if let Some(m) = extract_codex_model(&thread_val) {
        resolved_model = Some(m);
    }
    track.external_session_id = Some(thread_id.clone());

    let interactive_perms = req.interactive_permissions.unwrap_or(true);
    let approval_policy = if interactive_perms && !matches!(perm, "plan" | "bypassPermissions") {
        "on-request"
    } else {
        "never"
    };
    let perm_scope = req
        .session_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(turn_id);

    let prepared = prepare_cli_prompt_and_images(&req.prompt, &req.images);
    let mut turn_inputs = vec![json!({ "type": "text", "text": prepared.clean_prompt })];
    for img in &prepared.images {
        if let Some(ref p) = img.local_path {
            turn_inputs.push(json!({ "type": "localImage", "path": p }));
        } else if let Some(ref url) = img.data_url {
            turn_inputs.push(json!({ "type": "image", "url": url }));
        }
    }
    let mut turn_params = json!({
        "threadId": thread_id,
        "input": turn_inputs,
        "cwd": cwd_str,
        "approvalPolicy": approval_policy,
        "summary": "auto"
    });
    if let Some(m) = model {
        turn_params["model"] = json!(m);
    }
    if let Some(eff) = req.reasoning_effort.as_deref().map(str::trim) {
        let lower = eff.to_ascii_lowercase();
        if matches!(lower.as_str(), "minimal" | "low" | "medium" | "high" | "xhigh" | "max") {
            turn_params["effort"] = json!(lower);
        }
    }

    let turn_res = match proc
        .send_rpc_and_wait(
            "turn/start",
            turn_params,
            approval_decision,
            Some(&mut early_notifications),
        )
        .await
    {
        Ok(v) => v,
        Err(reason) => {
            proc.kill().await;
            return CodexRunOutcome::FallbackToExec(format!(
                "codex app-server turn/start failed: {reason}"
            ));
        }
    };
    if let Some(m) = extract_codex_model(&turn_res) {
        resolved_model = Some(m);
    }

    let codex_turn_id = turn_res
        .get("turn")
        .and_then(|t| t.get("id"))
        .and_then(Value::as_str)
        .map(str::to_string);

    active_turns.update_turn_meta(turn_id, "codex", &cwd_str, proc.pid);

    // Emit Start now that codex app-server turn is live
    if tx
        .send(to_sse_event(&CliStreamEvent::Start {
            turn_id: turn_id.to_string(),
            harness: "codex".to_string(),
            binary: "codex app-server".to_string(),
            cwd: cwd_str.clone(),
            pid: proc.pid,
        }))
        .await
        .is_err()
    {
        if let Some(ctid) = codex_turn_id.as_deref() {
            let _ = proc
                .write_json(&json!({
                    "jsonrpc": "2.0",
                    "id": proc.next_id,
                    "method": "turn/interrupt",
                    "params": { "threadId": thread_id, "turnId": ctid }
                }))
                .await;
            proc.next_id += 1;
        }
        proc.kill().await;
        active_turns.remove(turn_id);
        return CodexRunOutcome::Finished;
    }

    let mut accumulated_text = String::new();
    let mut cancelled = false;
    let mut clean_finish = false;
    let guard_cfg = TurnGuardConfig::from_env();
    let mut stall_deadline = tokio::time::Instant::now() + guard_cfg.stall_timeout;
    let mut loop_detector = ToolLoopDetector::new(guard_cfg.max_identical_tool_calls);

    // Replay any early notifications captured during turn/start response wait
    for notif in early_notifications {
        if let Some(method) = notif.get("method").and_then(Value::as_str) {
            let params = notif.get("params").unwrap_or(&Value::Null);
            for ev in translate_codex_app_server_notification(method, params, &mut track) {
                if let Some(tripped) = loop_detector.observe(&ev) {
                    track.turn_error = Some(format_tool_loop_error("codex", &tripped));
                    break;
                }
                if let CliStreamEvent::Delta { ref delta } = ev {
                    accumulated_text.push_str(delta);
                }
                if tx.send(to_sse_event(&ev)).await.is_err() {
                    cancelled = true;
                    break;
                }
            }
        }
        if cancelled || track.turn_error.is_some() {
            break;
        }
    }

    while !cancelled && !track.turn_completed && track.turn_error.is_none() {
        tokio::select! {
            _ = &mut *cancel_rx => {
                cancelled = true;
                if let Some(ctid) = codex_turn_id.as_deref() {
                    let _ = proc.write_json(&json!({
                        "jsonrpc": "2.0",
                        "id": proc.next_id,
                        "method": "turn/interrupt",
                        "params": { "threadId": thread_id, "turnId": ctid }
                    })).await;
                    proc.next_id += 1;
                }
                break;
            }
            _ = tx.closed() => {
                cancelled = true;
                if let Some(ctid) = codex_turn_id.as_deref() {
                    let _ = proc.write_json(&json!({
                        "jsonrpc": "2.0",
                        "id": proc.next_id,
                        "method": "turn/interrupt",
                        "params": { "threadId": thread_id, "turnId": ctid }
                    })).await;
                    proc.next_id += 1;
                }
                break;
            }
            _ = tokio::time::sleep_until(stall_deadline) => {
                track.turn_error = Some(format_turn_stall_error("codex", guard_cfg.stall_timeout.as_secs()));
                if let Some(ctid) = codex_turn_id.as_deref() {
                    let _ = proc.write_json(&json!({
                        "jsonrpc": "2.0",
                        "id": proc.next_id,
                        "method": "turn/interrupt",
                        "params": { "threadId": thread_id, "turnId": ctid }
                    })).await;
                    proc.next_id += 1;
                }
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
                        if let (Some(srv_id), Some(srv_method)) =
                            (val.get("id"), val.get("method").and_then(Value::as_str))
                        {
                            let srv_params = val.get("params").unwrap_or(&Value::Null);
                            let is_approval_method = matches!(
                                srv_method,
                                "item/commandExecution/requestApproval"
                                    | "item/fileChange/requestApproval"
                                    | "item/permissions/requestApproval"
                            );
                            if is_approval_method {
                                let (p_kind, p_title, p_detail) = if srv_method == "item/commandExecution/requestApproval" {
                                    let cmd = srv_params
                                        .get("command")
                                        .or_else(|| srv_params.get("parsedCmd"))
                                        .map(|v| preview_json(v, 220))
                                        .unwrap_or_else(|| preview_json(srv_params, 220));
                                    (
                                        "command".to_string(),
                                        "Shell command execution".to_string(),
                                        cmd,
                                    )
                                } else if srv_method == "item/fileChange/requestApproval" {
                                    let detail = srv_params
                                        .get("reason")
                                        .or_else(|| srv_params.get("grantRoot"))
                                        .or_else(|| srv_params.get("changes"))
                                        .map(|v| preview_json(v, 220))
                                        .unwrap_or_else(|| preview_json(srv_params, 220));
                                    (
                                        "file_change".to_string(),
                                        "Workspace file modification".to_string(),
                                        detail,
                                    )
                                } else {
                                    (
                                        "permissions".to_string(),
                                        "Runtime capability grant".to_string(),
                                        preview_json(srv_params, 220),
                                    )
                                };

                                let (risk, risk_reasons) =
                                    assess_permission_risk(&p_kind, &p_title, &p_detail);
                                let fp = build_permission_fingerprint(&p_kind, &p_title, &p_detail);
                                let prompt_decision =
                                    should_prompt_interactively(perm, risk, interactive_perms);

                                let resolved_decision = match prompt_decision {
                                    PromptDecision::AutoReject => PermissionDecision::Reject,
                                    PromptDecision::AutoAllow => PermissionDecision::AllowOnce,
                                    PromptDecision::PromptUser => {
                                        if active_turns
                                            .permission_gate
                                            .is_session_granted(perm_scope, &p_kind, &fp)
                                        {
                                            PermissionDecision::AllowSession
                                        } else {
                                            let request_id = format!(
                                                "perm_{}",
                                                &uuid::Uuid::new_v4().simple().to_string()[..12]
                                            );
                                            let options = vec![
                                                PermissionOption {
                                                    option_id: "accept".into(),
                                                    label: "Allow once".into(),
                                                    kind: "allow_once".into(),
                                                },
                                                PermissionOption {
                                                    option_id: "acceptForSession".into(),
                                                    label: "Allow session".into(),
                                                    kind: "allow_session".into(),
                                                },
                                                PermissionOption {
                                                    option_id: "decline".into(),
                                                    label: "Deny".into(),
                                                    kind: "reject_once".into(),
                                                },
                                            ];
                                            let pending_req = PendingPermissionRequest {
                                                request_id: request_id.clone(),
                                                turn_id: turn_id.to_string(),
                                                session_id: req.session_id.clone(),
                                                harness: "codex".to_string(),
                                                kind: p_kind,
                                                title: p_title,
                                                detail: p_detail,
                                                risk_level: risk,
                                                risk_reasons,
                                                options: options.clone(),
                                                created_at_ms: now_millis(),
                                            };
                                            let res_rx = active_turns
                                                .permission_gate
                                                .register_request(pending_req.clone());
                                            let _ = tx
                                                .send(to_sse_event(&CliStreamEvent::PermissionRequest {
                                                    request_id: pending_req.request_id,
                                                    turn_id: pending_req.turn_id,
                                                    harness: pending_req.harness,
                                                    kind: pending_req.kind,
                                                    title: pending_req.title,
                                                    detail: pending_req.detail,
                                                    risk_level: pending_req.risk_level.as_str().to_string(),
                                                    risk_reasons: pending_req.risk_reasons,
                                                    options,
                                                }))
                                                .await;

                                            let resolved = tokio::select! {
                                                _ = &mut *cancel_rx => {
                                                    cancelled = true;
                                                    None
                                                }
                                                _ = tx.closed() => {
                                                    cancelled = true;
                                                    None
                                                }
                                                r = res_rx => r.ok(),
                                                _ = tokio::time::sleep(std::time::Duration::from_secs(300)) => {
                                                    active_turns.permission_gate.cancel_for_turn(turn_id);
                                                    None
                                                }
                                            };
                                            stall_deadline = tokio::time::Instant::now() + guard_cfg.stall_timeout;

                                            if cancelled {
                                                if let Some(ctid) = codex_turn_id.as_deref() {
                                                    let _ = proc.write_json(&json!({
                                                        "jsonrpc": "2.0",
                                                        "id": proc.next_id,
                                                        "method": "turn/interrupt",
                                                        "params": { "threadId": thread_id, "turnId": ctid }
                                                    })).await;
                                                    proc.next_id += 1;
                                                }
                                                break;
                                            }

                                            let dec = resolved
                                                .map(|r| r.decision)
                                                .unwrap_or(PermissionDecision::Reject);
                                            let codex_opt = match dec {
                                                PermissionDecision::AllowOnce => "accept",
                                                PermissionDecision::AllowSession => "acceptForSession",
                                                PermissionDecision::Reject => "decline",
                                            };
                                            let _ = tx
                                                .send(to_sse_event(&CliStreamEvent::PermissionResolved {
                                                    request_id,
                                                    decision: dec.as_str().to_string(),
                                                    option_id: Some(codex_opt.to_string()),
                                                }))
                                                .await;
                                            dec
                                        }
                                    }
                                };

                                let codex_decision_str = match resolved_decision {
                                    PermissionDecision::AllowOnce => "accept",
                                    PermissionDecision::AllowSession => "acceptForSession",
                                    PermissionDecision::Reject => "decline",
                                };
                                if proc
                                    .reply_server_request(srv_id, srv_method, srv_params, codex_decision_str)
                                    .await
                                    .is_err()
                                {
                                    break;
                                }
                                continue;
                            }

                            if proc
                                .reply_server_request(srv_id, srv_method, srv_params, approval_decision)
                                .await
                                .is_err()
                            {
                                break;
                            }
                            continue;
                        }
                        if let Some(method) = val.get("method").and_then(Value::as_str) {
                            let params = val.get("params").unwrap_or(&Value::Null);
                            for ev in translate_codex_app_server_notification(method, params, &mut track) {
                                if let Some(tripped) = loop_detector.observe(&ev) {
                                    track.turn_error = Some(format_tool_loop_error("codex", &tripped));
                                    if let Some(ctid) = codex_turn_id.as_deref() {
                                        let _ = proc.write_json(&json!({
                                            "jsonrpc": "2.0",
                                            "id": proc.next_id,
                                            "method": "turn/interrupt",
                                            "params": { "threadId": thread_id, "turnId": ctid }
                                        })).await;
                                        proc.next_id += 1;
                                    }
                                    break;
                                }
                                if let CliStreamEvent::Delta { ref delta } = ev {
                                    accumulated_text.push_str(delta);
                                }
                                if tx.send(to_sse_event(&ev)).await.is_err() {
                                    cancelled = true;
                                    break;
                                }
                            }
                            if cancelled || track.turn_error.is_some() {
                                break;
                            }
                        }
                    }
                    Ok(None) | Err(_) => break,
                }
            }
        }
    }

    if track.turn_completed && !cancelled && track.turn_error.is_none() {
        clean_finish = true;
    }

    active_turns.remove(turn_id);
    let stderr_text = proc.stderr_tail.lock().clone();

    if clean_finish {
        active_turns.codex_pool.return_warm(pool_key, proc);
    } else {
        proc.kill().await;
    }

    let duration_ms = started.elapsed().as_millis() as u64;
    let mut input_tokens = track.input_tokens;
    let mut output_tokens = track.output_tokens;
    if input_tokens == 0 {
        input_tokens = (prepared.clean_prompt.len() / 4).max(1) as u64;
    }
    if output_tokens == 0 && !accumulated_text.is_empty() {
        output_tokens = (accumulated_text.len() / 4).max(1) as u64;
    }

    let resolved_model = track
        .resolved_model
        .or(resolved_model)
        .or_else(|| model.map(ToString::to_string))
        .or_else(|| crate::cli_adapter::probe_cli_configured_model("codex"));

    if cancelled {
        let _ = tx
            .send(to_sse_event(&CliStreamEvent::Done {
                turn_id: turn_id.to_string(),
                harness: "codex".to_string(),
                final_text: if accumulated_text.is_empty() {
                    "[CLI turn cancelled]".to_string()
                } else {
                    accumulated_text
                },
                external_session_id: track.external_session_id,
                input_tokens,
                output_tokens,
                resolved_model: resolved_model.clone(),
                duration_ms,
                exit_code: 0,
            }))
            .await;
        return CodexRunOutcome::Finished;
    }

    if let Some(err_msg) = track.turn_error {
        if accumulated_text.trim().is_empty()
            || err_msg.starts_with("[CLI_TURN_STALLED]")
            || err_msg.starts_with("[CLI_TOOL_LOOP_DETECTED]")
        {
            let msg = if err_msg.starts_with("[CLI_TURN_STALLED]")
                || err_msg.starts_with("[CLI_TOOL_LOOP_DETECTED]")
            {
                err_msg
            } else {
                classify_cli_error("codex", &err_msg, 1)
            };
            let _ = tx
                .send(to_sse_event(&CliStreamEvent::Error {
                    message: msg,
                    exit_code: 1,
                    stderr: stderr_text,
                }))
                .await;
            return CodexRunOutcome::Finished;
        }
    }

    let _ = tx
        .send(to_sse_event(&CliStreamEvent::Done {
            turn_id: turn_id.to_string(),
            harness: "codex".to_string(),
            final_text: accumulated_text,
            external_session_id: track.external_session_id,
            input_tokens,
            output_tokens,
            resolved_model,
            duration_ms,
            exit_code: 0,
        }))
        .await;
    CodexRunOutcome::Finished
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn translates_codex_app_server_streaming_notifications_without_duplicating_completed_message() {
        let mut st = CodexTurnTrackState::default();

        let ev1 = translate_codex_app_server_notification(
            "thread/started",
            &json!({ "thread": { "id": "th_01" } }),
            &mut st,
        );
        assert!(ev1.is_empty());
        assert_eq!(st.external_session_id.as_deref(), Some("th_01"));

        let ev_think = translate_codex_app_server_notification(
            "item/reasoning/summaryTextDelta",
            &json!({ "threadId": "th_01", "turnId": "tu_1", "itemId": "rs_1", "delta": "Checking cwd...", "summaryIndex": 0 }),
            &mut st,
        );
        assert_eq!(
            ev_think,
            vec![CliStreamEvent::Thinking {
                delta: "Checking cwd...".into()
            }]
        );

        let ev_tool_start = translate_codex_app_server_notification(
            "item/started",
            &json!({ "threadId": "th_01", "turnId": "tu_1", "item": { "id": "cmd_1", "type": "commandExecution", "command": "ls -la" } }),
            &mut st,
        );
        assert!(matches!(
            ev_tool_start.first(),
            Some(CliStreamEvent::ToolCall { tool_name, .. }) if tool_name == "ls -la"
        ));

        let ev_tool_end = translate_codex_app_server_notification(
            "item/completed",
            &json!({ "threadId": "th_01", "turnId": "tu_1", "item": { "id": "cmd_1", "type": "commandExecution", "command": "ls -la", "exitCode": 0, "aggregatedOutput": "ok" } }),
            &mut st,
        );
        assert!(matches!(
            ev_tool_end.first(),
            Some(CliStreamEvent::ToolResult { is_error: false, .. })
        ));

        let d1 = translate_codex_app_server_notification(
            "item/agentMessage/delta",
            &json!({ "threadId": "th_01", "turnId": "tu_1", "itemId": "msg_1", "delta": "Hello " }),
            &mut st,
        );
        let d2 = translate_codex_app_server_notification(
            "item/agentMessage/delta",
            &json!({ "threadId": "th_01", "turnId": "tu_1", "itemId": "msg_1", "delta": "world" }),
            &mut st,
        );
        assert_eq!(
            d1,
            vec![CliStreamEvent::Delta {
                delta: "Hello ".into()
            }]
        );
        assert_eq!(
            d2,
            vec![CliStreamEvent::Delta {
                delta: "world".into()
            }]
        );

        // Trailing item/completed for msg_1 must NOT duplicate "Hello world"
        let dup = translate_codex_app_server_notification(
            "item/completed",
            &json!({ "threadId": "th_01", "turnId": "tu_1", "item": { "id": "msg_1", "type": "agentMessage", "text": "Hello world" } }),
            &mut st,
        );
        assert!(dup.is_empty());

        // Non-streamed item msg_2 SHOULD still emit its completed text as fallback
        let fallback = translate_codex_app_server_notification(
            "item/completed",
            &json!({ "threadId": "th_01", "turnId": "tu_1", "item": { "id": "msg_2", "type": "agentMessage", "text": "Fallback" } }),
            &mut st,
        );
        assert_eq!(
            fallback,
            vec![CliStreamEvent::Delta {
                delta: "Fallback".into()
            }]
        );

        translate_codex_app_server_notification(
            "thread/tokenUsage/updated",
            &json!({ "threadId": "th_01", "turnId": "tu_1", "tokenUsage": { "last": { "inputTokens": 120, "outputTokens": 45 }, "total": { "inputTokens": 240, "outputTokens": 90 } } }),
            &mut st,
        );
        assert_eq!(st.input_tokens, 120);
        assert_eq!(st.output_tokens, 45);

        translate_codex_app_server_notification(
            "turn/completed",
            &json!({ "threadId": "th_01", "turn": { "id": "tu_1", "status": "completed" } }),
            &mut st,
        );
        assert!(st.turn_completed);
        assert!(st.turn_error.is_none());
    }
}
