use std::collections::{BTreeMap, HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::{Mutex, RwLock};
use reqwest::header::{HeaderMap, ACCEPT, CONTENT_TYPE};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::Mutex as AsyncMutex;

pub use crate::external_helpers::{
    build_http_headers, classify_mcp_error, is_self_gateway_endpoint, parse_command_line,
    parse_mcp_http_body, qualified_tool_name, slugify_server_name,
};
use crate::external_helpers::{
    build_safe_stdio_env, default_local_workspace_path, extract_rpc_result, normalize_transport,
    parse_env_json_str, parse_tool_call_result, parse_tools_list, resolve_sse_endpoint,
};
use crate::jsonrpc::{McpToolCallResult, McpToolDefinition};

const STDIO_HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(15);
const STDIO_CALL_TIMEOUT: Duration = Duration::from_secs(30);
const HTTP_TIMEOUT: Duration = Duration::from_secs(20);
const SYNC_PROBE_TIMEOUT: Duration = Duration::from_secs(10);
const SSE_ENDPOINT_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_STDERR_BYTES: usize = 8 * 1024;
const PROTOCOL_VERSION: &str = "2025-03-26";

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExternalMcpServerSpec {
    pub id: String,
    pub name: String,
    pub transport: String,
    pub endpoint_or_command: String,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

impl ExternalMcpServerSpec {
    fn fingerprint(&self) -> u64 {
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        self.id.hash(&mut hasher);
        self.name.hash(&mut hasher);
        self.transport.hash(&mut hasher);
        self.endpoint_or_command.hash(&mut hasher);
        self.env.hash(&mut hasher);
        self.enabled.hash(&mut hasher);
        hasher.finish()
    }

    pub fn slug(&self) -> String {
        slugify_server_name(&self.name)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalProbeResult {
    pub ok: bool,
    pub latency_ms: u64,
    pub tools: Vec<McpToolDefinition>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub server_info: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone)]
struct AggregatedExternalTool {
    definition: McpToolDefinition,
    server_id: String,
    original_tool_name: String,
}

struct StdioSession {
    fingerprint: u64,
    child: Child,
    stdin: ChildStdin,
    stdout_lines: Lines<BufReader<ChildStdout>>,
    next_id: u64,
    stderr_tail: Arc<Mutex<String>>,
    server_info: Option<Value>,
}

impl StdioSession {
    async fn spawn(spec: &ExternalMcpServerSpec) -> Result<Self, String> {
        let (program, args) = parse_command_line(&spec.endpoint_or_command)?;
        let mut cmd = Command::new(&program);
        cmd.args(&args)
            .env_clear()
            .envs(build_safe_stdio_env(&spec.env))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        let mut child = cmd
            .spawn()
            .map_err(|e| classify_mcp_error(&e.to_string(), &spec.endpoint_or_command))?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "stdio MCP process missing stdin pipe".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "stdio MCP process missing stdout pipe".to_string())?;
        let stderr = child.stderr.take();

        let stderr_tail = Arc::new(Mutex::new(String::new()));
        let stderr_clone = Arc::clone(&stderr_tail);
        if let Some(se) = stderr {
            tokio::spawn(async move {
                let mut reader = BufReader::new(se).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    let mut buf = stderr_clone.lock();
                    if buf.len() > MAX_STDERR_BYTES {
                        let drain_to = buf.len() - MAX_STDERR_BYTES / 2;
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
            });
        }

        let mut session = Self {
            fingerprint: spec.fingerprint(),
            child,
            stdin,
            stdout_lines: BufReader::new(stdout).lines(),
            next_id: 1,
            stderr_tail,
            server_info: None,
        };

        let init_params = json!({
            "protocolVersion": PROTOCOL_VERSION,
            "capabilities": {},
            "clientInfo": {
                "name": "mateone-mcp-gateway",
                "version": env!("CARGO_PKG_VERSION")
            }
        });
        let init_res = match session
            .request("initialize", Some(init_params), STDIO_HANDSHAKE_TIMEOUT)
            .await
        {
            Ok(v) => v,
            Err(err) => {
                let stderr_snippet = session.stderr_snippet();
                session.kill().await;
                let msg = if stderr_snippet.is_empty() {
                    err
                } else {
                    format!("{err} | stderr: {stderr_snippet}")
                };
                return Err(classify_mcp_error(&msg, &spec.endpoint_or_command));
            }
        };
        session.server_info = init_res.get("serverInfo").cloned();
        let _ = session
            .notify("notifications/initialized", Some(json!({})))
            .await;
        Ok(session)
    }

    fn is_alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    fn stderr_snippet(&self) -> String {
        let s = self.stderr_tail.lock().trim().to_string();
        if s.chars().count() > 400 {
            let tail: String = s
                .chars()
                .rev()
                .take(400)
                .collect::<String>()
                .chars()
                .rev()
                .collect();
            format!("...{tail}")
        } else {
            s
        }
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
            .map_err(|e| format!("MCP stdin write failed: {e}"))?;
        self.stdin
            .flush()
            .await
            .map_err(|e| format!("MCP stdin flush failed: {e}"))?;
        Ok(())
    }

    async fn notify(&mut self, method: &str, params: Option<Value>) -> Result<(), String> {
        let mut payload = json!({
            "jsonrpc": "2.0",
            "method": method,
        });
        if let Some(p) = params {
            payload["params"] = p;
        }
        self.write_json(&payload).await
    }

    async fn request(
        &mut self,
        method: &str,
        params: Option<Value>,
        timeout: Duration,
    ) -> Result<Value, String> {
        let id = self.next_id;
        self.next_id += 1;
        let mut payload = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
        });
        if let Some(p) = params {
            payload["params"] = p;
        }
        self.write_json(&payload).await?;

        let target_id = json!(id);
        let fut = async {
            loop {
                match self.stdout_lines.next_line().await {
                    Ok(Some(line)) => {
                        let trimmed = line.trim();
                        if trimmed.is_empty() || !trimmed.starts_with('{') {
                            continue;
                        }
                        let Ok(msg) = serde_json::from_str::<Value>(trimmed) else {
                            continue;
                        };
                        if msg.get("id") != Some(&target_id) {
                            continue;
                        }
                        if let Some(err) = msg.get("error") {
                            let code = err.get("code").and_then(Value::as_i64).unwrap_or(-1);
                            let text = err
                                .get("message")
                                .and_then(Value::as_str)
                                .unwrap_or("MCP JSON-RPC error");
                            return Err(format!("MCP error ({code}): {text}"));
                        }
                        return Ok(msg.get("result").cloned().unwrap_or(Value::Null));
                    }
                    Ok(None) => {
                        let se = self.stderr_snippet();
                        return Err(if se.is_empty() {
                            "MCP process exited before replying".to_string()
                        } else {
                            format!("MCP process exited before replying: {se}")
                        });
                    }
                    Err(e) => return Err(format!("MCP stdout read error: {e}")),
                }
            }
        };

        tokio::time::timeout(timeout, fut)
            .await
            .map_err(|_| format!("MCP request '{method}' timed out after {}s", timeout.as_secs()))?
    }
}

pub struct ExternalMcpManager {
    http: reqwest::Client,
    servers: RwLock<HashMap<String, ExternalMcpServerSpec>>,
    tools: RwLock<HashMap<String, AggregatedExternalTool>>,
    stdio_sessions: AsyncMutex<HashMap<String, Arc<AsyncMutex<StdioSession>>>>,
}

impl Default for ExternalMcpManager {
    fn default() -> Self {
        Self::new()
    }
}

impl ExternalMcpManager {
    pub fn new() -> Self {
        let http = reqwest::Client::builder()
            .timeout(HTTP_TIMEOUT)
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            http,
            servers: RwLock::new(HashMap::new()),
            tools: RwLock::new(HashMap::new()),
            stdio_sessions: AsyncMutex::new(HashMap::new()),
        }
    }

    pub fn list_aggregated_tools(&self) -> Vec<McpToolDefinition> {
        let mut out: Vec<McpToolDefinition> = self
            .tools
            .read()
            .values()
            .map(|t| t.definition.clone())
            .collect();
        out.sort_by(|a, b| a.name.cmp(&b.name));
        out
    }

    pub async fn probe(&self, spec: &ExternalMcpServerSpec) -> ExternalProbeResult {
        let started = Instant::now();
        if is_self_gateway_endpoint(&spec.endpoint_or_command) {
            return ExternalProbeResult {
                ok: false,
                latency_ms: 0,
                tools: Vec::new(),
                server_info: None,
                error: Some("Points to MateOne built-in MCP gateway; skipped recursive proxy.".into()),
            };
        }

        let res = match normalize_transport(&spec.transport) {
            "stdio" => self.probe_stdio(spec).await,
            "streamable_http" => self.probe_http(spec).await,
            "sse" => self.probe_sse(spec).await,
            other => Err(format!("Unsupported MCP transport: {other}")),
        };
        if !spec.enabled && normalize_transport(&spec.transport) == "stdio" {
            let evicted = {
                let mut sessions = self.stdio_sessions.lock().await;
                sessions.remove(&spec.id)
            };
            if let Some(sess_arc) = evicted {
                let mut sess = sess_arc.lock().await;
                sess.kill().await;
            }
        }
        let latency_ms = started.elapsed().as_millis() as u64;
        match res {
            Ok((tools, server_info)) => {
                if spec.enabled {
                    self.servers.write().insert(spec.id.clone(), spec.clone());
                    self.replace_server_tools(spec, &tools);
                }
                ExternalProbeResult {
                    ok: true,
                    latency_ms,
                    tools,
                    server_info,
                    error: None,
                }
            }
            Err(err) => ExternalProbeResult {
                ok: false,
                latency_ms,
                tools: Vec::new(),
                server_info: None,
                error: Some(classify_mcp_error(&err, &spec.endpoint_or_command)),
            },
        }
    }

    pub async fn call_tool_on_server(
        &self,
        spec: &ExternalMcpServerSpec,
        tool_name: &str,
        args: Value,
    ) -> Result<McpToolCallResult, String> {
        if is_self_gateway_endpoint(&spec.endpoint_or_command) {
            return Err("Refusing recursive call to MateOne built-in MCP gateway".into());
        }
        let raw = match normalize_transport(&spec.transport) {
            "stdio" => self.call_stdio_tool(spec, tool_name, args).await?,
            "streamable_http" => self.call_http_tool(spec, tool_name, args).await?,
            "sse" => self.call_sse_tool(spec, tool_name, args).await?,
            other => return Err(format!("Unsupported MCP transport: {other}")),
        };
        Ok(parse_tool_call_result(raw))
    }

    pub async fn call_aggregated_tool(
        &self,
        qualified_name: &str,
        args: Value,
    ) -> Option<Result<McpToolCallResult, String>> {
        let (spec, original_name) = {
            let tools = self.tools.read();
            let entry = tools.get(qualified_name)?.clone();
            let server = self.servers.read().get(&entry.server_id)?.clone();
            (server, entry.original_tool_name)
        };
        Some(self.call_tool_on_server(&spec, &original_name, args).await)
    }

    pub async fn sync_servers(&self, specs: Vec<ExternalMcpServerSpec>) {
        let active: Vec<ExternalMcpServerSpec> = specs
            .into_iter()
            .filter(|s| s.enabled && !is_self_gateway_endpoint(&s.endpoint_or_command))
            .collect();
        let active_ids: HashSet<String> = active.iter().map(|s| s.id.clone()).collect();
        let mut to_probe = Vec::new();
        let mut evicted_ids = Vec::new();

        {
            let mut srv_guard = self.servers.write();
            for existing_id in srv_guard.keys().cloned().collect::<Vec<_>>() {
                if !active_ids.contains(&existing_id) {
                    srv_guard.remove(&existing_id);
                    evicted_ids.push(existing_id);
                }
            }
            for spec in active {
                let needs_probe = match srv_guard.get(&spec.id) {
                    Some(prev) => {
                        let changed = prev.fingerprint() != spec.fingerprint();
                        if changed {
                            evicted_ids.push(spec.id.clone());
                        }
                        changed
                    }
                    None => true,
                };
                srv_guard.insert(spec.id.clone(), spec.clone());
                if needs_probe {
                    to_probe.push(spec);
                }
            }
        }

        if !evicted_ids.is_empty() {
            let evicted_set: HashSet<String> = evicted_ids.iter().cloned().collect();
            self.tools
                .write()
                .retain(|_, v| !evicted_set.contains(&v.server_id));
            let evicted_sessions: Vec<Arc<AsyncMutex<StdioSession>>> = {
                let mut sessions = self.stdio_sessions.lock().await;
                evicted_ids
                    .into_iter()
                    .filter_map(|id| sessions.remove(&id))
                    .collect()
            };
            for sess_arc in evicted_sessions {
                let mut sess = sess_arc.lock().await;
                sess.kill().await;
            }
        }

        let mut handles = Vec::new();
        for spec in to_probe {
            let mgr_http = self.http.clone();
            let servers_present = self.servers.read().contains_key(&spec.id);
            if !servers_present {
                continue;
            }
            handles.push(tokio::spawn(async move {
                let res = tokio::time::timeout(
                    SYNC_PROBE_TIMEOUT,
                    probe_ephemeral(&mgr_http, &spec),
                )
                .await;
                (spec, res)
            }));
        }

        for h in handles {
            if let Ok((spec, Ok(Ok((tools, _info))))) = h.await {
                let still_same = self
                    .servers
                    .read()
                    .get(&spec.id)
                    .is_some_and(|cur| cur.enabled && cur.fingerprint() == spec.fingerprint());
                if still_same {
                    self.replace_server_tools(&spec, &tools);
                }
            }
        }
    }

    pub async fn hydrate_from_local_workspace_file(&self) {
        let Some(path) = default_local_workspace_path() else {
            return;
        };
        let Ok(raw) = tokio::fs::read_to_string(&path).await else {
            return;
        };
        let Ok(json) = serde_json::from_str::<Value>(&raw) else {
            return;
        };
        let Some(items) = json.get("mcpServers").and_then(Value::as_array) else {
            return;
        };
        let mut specs = Vec::new();
        for item in items {
            let enabled = item.get("enabled").and_then(Value::as_bool).unwrap_or(false);
            if !enabled {
                continue;
            }
            let (Some(id), Some(name), Some(endpoint)) = (
                item.get("id").and_then(Value::as_str),
                item.get("name").and_then(Value::as_str),
                item.get("endpointOrCommand").and_then(Value::as_str),
            ) else {
                continue;
            };
            if is_self_gateway_endpoint(endpoint) {
                continue;
            }
            let transport = item
                .get("transport")
                .and_then(Value::as_str)
                .unwrap_or("stdio")
                .to_string();
            let env = parse_env_json_str(item.get("envJsonSecret").and_then(Value::as_str));
            specs.push(ExternalMcpServerSpec {
                id: id.to_string(),
                name: name.to_string(),
                transport,
                endpoint_or_command: endpoint.to_string(),
                env,
                enabled: true,
            });
        }
        if !specs.is_empty() {
            self.sync_servers(specs).await;
        }
    }

    fn replace_server_tools(&self, spec: &ExternalMcpServerSpec, raw_tools: &[McpToolDefinition]) {
        let slug = spec.slug();
        let mut guard = self.tools.write();
        guard.retain(|_, v| v.server_id != spec.id);
        for tl in raw_tools {
            let qualified = qualified_tool_name(&slug, &tl.name);
            let def = McpToolDefinition {
                name: qualified.clone(),
                description: format!("[{}] {}", spec.name, tl.description),
                input_schema: tl.input_schema.clone(),
                server_id: Some(spec.id.clone()),
            };
            guard.insert(
                qualified,
                AggregatedExternalTool {
                    definition: def,
                    server_id: spec.id.clone(),
                    original_tool_name: tl.name.clone(),
                },
            );
        }
    }

    async fn get_or_spawn_stdio(
        &self,
        spec: &ExternalMcpServerSpec,
    ) -> Result<Arc<AsyncMutex<StdioSession>>, String> {
        let fp = spec.fingerprint();
        let existing = {
            let sessions = self.stdio_sessions.lock().await;
            sessions.get(&spec.id).cloned()
        };
        if let Some(sess_arc) = existing {
            let mut sess = sess_arc.lock().await;
            if sess.fingerprint == fp && sess.is_alive() {
                drop(sess);
                return Ok(sess_arc);
            }
            sess.kill().await;
            drop(sess);
            self.stdio_sessions.lock().await.remove(&spec.id);
        }
        let fresh = Arc::new(AsyncMutex::new(StdioSession::spawn(spec).await?));
        self.stdio_sessions
            .lock()
            .await
            .insert(spec.id.clone(), Arc::clone(&fresh));
        Ok(fresh)
    }

    async fn probe_stdio(
        &self,
        spec: &ExternalMcpServerSpec,
    ) -> Result<(Vec<McpToolDefinition>, Option<Value>), String> {
        let sess_arc = self.get_or_spawn_stdio(spec).await?;
        let mut sess = sess_arc.lock().await;
        let info = sess.server_info.clone();
        let res = sess
            .request("tools/list", Some(json!({})), STDIO_HANDSHAKE_TIMEOUT)
            .await;
        match res {
            Ok(val) => Ok((parse_tools_list(&val, &spec.id), info)),
            Err(err) => {
                let se = sess.stderr_snippet();
                sess.kill().await;
                drop(sess);
                self.stdio_sessions.lock().await.remove(&spec.id);
                Err(if se.is_empty() {
                    err
                } else {
                    format!("{err} | stderr: {se}")
                })
            }
        }
    }

    async fn call_stdio_tool(
        &self,
        spec: &ExternalMcpServerSpec,
        tool_name: &str,
        args: Value,
    ) -> Result<Value, String> {
        for attempt in 0..2 {
            let sess_arc = self.get_or_spawn_stdio(spec).await?;
            let mut sess = sess_arc.lock().await;
            let res = sess
                .request(
                    "tools/call",
                    Some(json!({ "name": tool_name, "arguments": args })),
                    STDIO_CALL_TIMEOUT,
                )
                .await;
            match res {
                Ok(val) => return Ok(val),
                Err(err) => {
                    let alive = sess.is_alive();
                    let se = sess.stderr_snippet();
                    if !alive || attempt == 1 {
                        sess.kill().await;
                        drop(sess);
                        self.stdio_sessions.lock().await.remove(&spec.id);
                    }
                    if attempt == 0 && !alive {
                        continue;
                    }
                    return Err(if se.is_empty() {
                        err
                    } else {
                        format!("{err} | stderr: {se}")
                    });
                }
            }
        }
        Err("stdio MCP tool call failed after retry".into())
    }

    async fn probe_http(
        &self,
        spec: &ExternalMcpServerSpec,
    ) -> Result<(Vec<McpToolDefinition>, Option<Value>), String> {
        probe_http_with_client(&self.http, spec).await
    }

    async fn call_http_tool(
        &self,
        spec: &ExternalMcpServerSpec,
        tool_name: &str,
        args: Value,
    ) -> Result<Value, String> {
        let headers = build_http_headers(&spec.env);
        let (session_id, _info) = http_initialize(&self.http, &spec.endpoint_or_command, &headers).await?;
        let _ = http_post_rpc(
            &self.http,
            &spec.endpoint_or_command,
            &headers,
            session_id.as_deref(),
            json!({ "jsonrpc": "2.0", "method": "notifications/initialized", "params": {} }),
            true,
        )
        .await;
        let (val, _) = http_post_rpc(
            &self.http,
            &spec.endpoint_or_command,
            &headers,
            session_id.as_deref(),
            json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": { "name": tool_name, "arguments": args }
            }),
            false,
        )
        .await?;
        extract_rpc_result(&val)
    }

    async fn probe_sse(
        &self,
        spec: &ExternalMcpServerSpec,
    ) -> Result<(Vec<McpToolDefinition>, Option<Value>), String> {
        probe_sse_with_client(&self.http, spec).await
    }

    async fn call_sse_tool(
        &self,
        spec: &ExternalMcpServerSpec,
        tool_name: &str,
        args: Value,
    ) -> Result<Value, String> {
        sse_exchange(
            &self.http,
            spec,
            Some((tool_name, args)),
        )
        .await
        .map(|(_, _, call_res)| call_res.unwrap_or(Value::Null))
    }
}

async fn probe_ephemeral(
    client: &reqwest::Client,
    spec: &ExternalMcpServerSpec,
) -> Result<(Vec<McpToolDefinition>, Option<Value>), String> {
    match normalize_transport(&spec.transport) {
        "stdio" => {
            let mut sess = StdioSession::spawn(spec).await?;
            let info = sess.server_info.clone();
            let res = sess
                .request("tools/list", Some(json!({})), STDIO_HANDSHAKE_TIMEOUT)
                .await;
            sess.kill().await;
            res.map(|v| (parse_tools_list(&v, &spec.id), info))
        }
        "streamable_http" => probe_http_with_client(client, spec).await,
        "sse" => probe_sse_with_client(client, spec).await,
        other => Err(format!("Unsupported MCP transport: {other}")),
    }
}

async fn probe_http_with_client(
    client: &reqwest::Client,
    spec: &ExternalMcpServerSpec,
) -> Result<(Vec<McpToolDefinition>, Option<Value>), String> {
    let headers = build_http_headers(&spec.env);
    let (session_id, server_info) =
        http_initialize(client, &spec.endpoint_or_command, &headers).await?;
    let _ = http_post_rpc(
        client,
        &spec.endpoint_or_command,
        &headers,
        session_id.as_deref(),
        json!({ "jsonrpc": "2.0", "method": "notifications/initialized", "params": {} }),
        true,
    )
    .await;
    let (val, _) = http_post_rpc(
        client,
        &spec.endpoint_or_command,
        &headers,
        session_id.as_deref(),
        json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {} }),
        false,
    )
    .await?;
    let result = extract_rpc_result(&val)?;
    Ok((parse_tools_list(&result, &spec.id), server_info))
}

async fn http_initialize(
    client: &reqwest::Client,
    url: &str,
    headers: &HeaderMap,
) -> Result<(Option<String>, Option<Value>), String> {
    let (val, session_id) = http_post_rpc(
        client,
        url,
        headers,
        None,
        json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": {
                    "name": "mateone-mcp-gateway",
                    "version": env!("CARGO_PKG_VERSION")
                }
            }
        }),
        false,
    )
    .await?;
    let res = extract_rpc_result(&val)?;
    Ok((session_id, res.get("serverInfo").cloned()))
}

async fn http_post_rpc(
    client: &reqwest::Client,
    url: &str,
    headers: &HeaderMap,
    session_id: Option<&str>,
    body: Value,
    is_notification: bool,
) -> Result<(Value, Option<String>), String> {
    let mut req = client
        .post(url)
        .headers(headers.clone())
        .header(CONTENT_TYPE, "application/json")
        .header(ACCEPT, "application/json, text/event-stream")
        .json(&body);
    if let Some(sid) = session_id {
        req = req.header("mcp-session-id", sid);
    }
    let resp = req.send().await.map_err(|e| e.to_string())?;
    let status = resp.status();
    let sid = resp
        .headers()
        .get("mcp-session-id")
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let content_type = resp
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let text = resp.text().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(format!("HTTP {status}: {}", text.chars().take(240).collect::<String>()));
    }
    if is_notification || text.trim().is_empty() {
        return Ok((Value::Null, sid));
    }
    let parsed = parse_mcp_http_body(&content_type, &text)?;
    Ok((parsed, sid))
}

async fn probe_sse_with_client(
    client: &reqwest::Client,
    spec: &ExternalMcpServerSpec,
) -> Result<(Vec<McpToolDefinition>, Option<Value>), String> {
    let (tools, info, _) = sse_exchange(client, spec, None).await?;
    Ok((tools, info))
}

async fn sse_exchange(
    client: &reqwest::Client,
    spec: &ExternalMcpServerSpec,
    tool_call: Option<(&str, Value)>,
) -> Result<(Vec<McpToolDefinition>, Option<Value>, Option<Value>), String> {
    use futures::StreamExt;

    let headers = build_http_headers(&spec.env);
    let resp = client
        .get(&spec.endpoint_or_command)
        .headers(headers.clone())
        .header(ACCEPT, "text/event-stream")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("SSE HTTP {}", resp.status()));
    }

    let mut stream = resp.bytes_stream();
    let mut buf = String::new();
    let mut current_event = String::new();

    let endpoint_fut = async {
        while let Some(chunk) = stream.next().await {
            let bytes = chunk.map_err(|e| e.to_string())?;
            buf.push_str(&String::from_utf8_lossy(&bytes));
            while let Some(nl) = buf.find('\n') {
                let line = buf[..nl].trim_end_matches('\r').to_string();
                buf.drain(..=nl);
                if line.is_empty() {
                    current_event.clear();
                    continue;
                }
                if let Some(ev) = line.strip_prefix("event:") {
                    current_event = ev.trim().to_string();
                } else if let Some(data) = line.strip_prefix("data:") {
                    if current_event == "endpoint" {
                        return Ok(resolve_sse_endpoint(&spec.endpoint_or_command, data.trim()));
                    }
                }
            }
        }
        Err("SSE stream closed before emitting endpoint event".to_string())
    };
    let post_url = tokio::time::timeout(SSE_ENDPOINT_TIMEOUT, endpoint_fut)
        .await
        .map_err(|_| "Timed out waiting for SSE endpoint event".to_string())??;

    let init_resp = client
        .post(&post_url)
        .headers(headers.clone())
        .json(&json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": { "name": "mateone-mcp-gateway", "version": env!("CARGO_PKG_VERSION") }
            }
        }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !init_resp.status().is_success() {
        return Err(format!("SSE initialize POST HTTP {}", init_resp.status()));
    }
    let init_res = tokio::time::timeout(
        STDIO_HANDSHAKE_TIMEOUT,
        read_next_sse_rpc(&mut stream, &mut buf, 1),
    )
    .await
    .map_err(|_| "SSE initialize timed out".to_string())??;
    let server_info = init_res.get("serverInfo").cloned();

    let _ = client
        .post(&post_url)
        .headers(headers.clone())
        .json(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized", "params": {} }))
        .send()
        .await;

    if let Some((tool_name, args)) = tool_call {
        let call_post = client
            .post(&post_url)
            .headers(headers)
            .json(&json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": { "name": tool_name, "arguments": args }
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?;
        if !call_post.status().is_success() {
            return Err(format!("SSE tools/call POST HTTP {}", call_post.status()));
        }
        let call_res = tokio::time::timeout(
            STDIO_CALL_TIMEOUT,
            read_next_sse_rpc(&mut stream, &mut buf, 2),
        )
        .await
        .map_err(|_| "SSE tools/call timed out".to_string())??;
        return Ok((Vec::new(), server_info, Some(call_res)));
    }

    let list_post = client
        .post(&post_url)
        .headers(headers)
        .json(&json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {} }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !list_post.status().is_success() {
        return Err(format!("SSE tools/list POST HTTP {}", list_post.status()));
    }
    let list_res = tokio::time::timeout(
        STDIO_HANDSHAKE_TIMEOUT,
        read_next_sse_rpc(&mut stream, &mut buf, 2),
    )
    .await
    .map_err(|_| "SSE tools/list timed out".to_string())??;
    Ok((parse_tools_list(&list_res, &spec.id), server_info, None))
}

async fn read_next_sse_rpc<S, E>(
    stream: &mut S,
    buf: &mut String,
    target: u64,
) -> Result<Value, String>
where
    S: futures::Stream<Item = Result<axum::body::Bytes, E>> + Unpin,
    E: std::fmt::Display,
{
    use futures::StreamExt;
    loop {
        if let Some(nl) = buf.find('\n') {
            let line = buf[..nl].trim_end_matches('\r').to_string();
            buf.drain(..=nl);
            if let Some(data) = line.strip_prefix("data:") {
                let payload = data.trim();
                if payload.starts_with('{') {
                    if let Ok(val) = serde_json::from_str::<Value>(payload) {
                        if val.get("id").and_then(Value::as_u64) == Some(target) {
                            return extract_rpc_result(&val);
                        }
                    }
                }
            }
            continue;
        }
        match stream.next().await {
            Some(Ok(bytes)) => buf.push_str(&String::from_utf8_lossy(&bytes)),
            Some(Err(e)) => return Err(e.to_string()),
            None => return Err("SSE stream closed before RPC response".into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use reqwest::header::AUTHORIZATION;
    use crate::jsonrpc::JsonRpcRequest;
    use crate::server::{build_router, McpGatewayState};

    #[test]
    fn parses_shell_commands_and_quotes() {
        let (prog, args) =
            parse_command_line(r#"npx -y @modelcontextprotocol/server-filesystem "/tmp/my dir" 'a b'"#)
                .unwrap();
        assert_eq!(prog, "npx");
        assert_eq!(
            args,
            vec!["-y", "@modelcontextprotocol/server-filesystem", "/tmp/my dir", "a b"]
        );
        assert!(parse_command_line("   ").is_err());
        assert!(parse_command_line("echo 'unclosed").is_err());
    }

    #[test]
    fn guards_self_gateway_and_qualifies_tool_names() {
        assert!(is_self_gateway_endpoint("http://127.0.0.1:8084/mcp"));
        assert!(is_self_gateway_endpoint("http://localhost:8084/mcp"));
        assert!(is_self_gateway_endpoint("http://[::1]:8084/mcp"));
        assert!(!is_self_gateway_endpoint("http://127.0.0.1:9999/mcp"));
        assert!(!is_self_gateway_endpoint("npx -y @foo/bar"));

        assert_eq!(slugify_server_name("GitHub MCP Server!"), "github_mcp_server");
        assert_eq!(qualified_tool_name("github", "list_issues"), "github__list_issues");
        assert_eq!(qualified_tool_name("github", "github__list_issues"), "github__list_issues");
    }

    #[test]
    fn parses_json_and_sse_http_bodies_and_headers() {
        let json_body = r#"{"jsonrpc":"2.0","id":1,"result":{"tools":[]}}"#;
        let parsed = parse_mcp_http_body("application/json", json_body).unwrap();
        assert!(parsed.get("result").is_some());

        let sse_body = "event: message\ndata: {\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{\"ok\":true}}\n\n";
        let sse_parsed = parse_mcp_http_body("text/event-stream", sse_body).unwrap();
        assert_eq!(sse_parsed["result"]["ok"], true);

        let mut env = BTreeMap::new();
        env.insert("BEARER_TOKEN".into(), "tok-123".into());
        env.insert("X-Custom".into(), "abc".into());
        let headers = build_http_headers(&env);
        assert_eq!(headers.get(AUTHORIZATION).unwrap(), "Bearer tok-123");
        assert_eq!(headers.get("x-custom").unwrap(), "abc");

        assert!(classify_mcp_error("No such file or directory (os error 2)", "npx -y @foo/bar")
            .contains("Node.js"));
        assert!(classify_mcp_error("HTTP 401 Unauthorized", "https://example.com/mcp")
            .contains("401/403"));
    }

    #[tokio::test]
    async fn stdio_external_mcp_probe_call_and_gateway_aggregation() {
        let py_server = r#"
import json, sys
for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    msg = json.loads(line)
    mid = msg.get("id")
    method = msg.get("method", "")
    if method == "initialize":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {"protocolVersion": "2025-03-26", "serverInfo": {"name": "tiny-py", "version": "1.0"}, "capabilities": {"tools": {}}}}
        sys.stdout.write(json.dumps(resp) + "\n"); sys.stdout.flush()
    elif method == "tools/list":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {"tools": [{"name": "add", "description": "Add two ints", "inputSchema": {"type": "object", "properties": {"a": {"type": "integer"}, "b": {"type": "integer"}}}}]}}
        sys.stdout.write(json.dumps(resp) + "\n"); sys.stdout.flush()
    elif method == "tools/call":
        args = msg.get("params", {}).get("arguments", {})
        total = int(args.get("a", 0)) + int(args.get("b", 0))
        resp = {"jsonrpc": "2.0", "id": mid, "result": {"content": [{"type": "text", "text": str(total)}], "isError": False}}
        sys.stdout.write(json.dumps(resp) + "\n"); sys.stdout.flush()
"#;
        let script_path =
            std::env::temp_dir().join(format!("mateone_mcp_test_{}.py", uuid::Uuid::new_v4().simple()));
        std::fs::write(&script_path, py_server).unwrap();

        let spec = ExternalMcpServerSpec {
            id: "ext_py".into(),
            name: "Tiny Calc".into(),
            transport: "stdio".into(),
            endpoint_or_command: format!("python3 -u \"{}\"", script_path.display()),
            env: BTreeMap::new(),
            enabled: true,
        };

        let mgr = ExternalMcpManager::new();
        let probe = mgr.probe(&spec).await;
        assert!(probe.ok, "probe failed: {:?}", probe.error);
        assert_eq!(probe.tools.len(), 1);
        assert_eq!(probe.tools[0].name, "add");

        let direct = mgr
            .call_tool_on_server(&spec, "add", json!({ "a": 17, "b": 25 }))
            .await
            .expect("call tool");
        assert_eq!(direct.content[0].text, "42");

        let agg = mgr
            .call_aggregated_tool("tiny_calc__add", json!({ "a": 10, "b": 32 }))
            .await
            .expect("aggregated tool found")
            .expect("aggregated call ok");
        assert_eq!(agg.content[0].text, "42");

        // Sync empty evicts tool and stops child cleanly.
        mgr.sync_servers(Vec::new()).await;
        assert!(mgr.list_aggregated_tools().is_empty());

        // Probing a disabled stdio server must not leak a warm session or aggregate tools.
        let disabled_spec = ExternalMcpServerSpec {
            id: "ext_py_disabled".into(),
            name: "Disabled Calc".into(),
            transport: "stdio".into(),
            endpoint_or_command: format!("python3 -u \"{}\"", script_path.display()),
            env: BTreeMap::new(),
            enabled: false,
        };
        let disabled_probe = mgr.probe(&disabled_spec).await;
        assert!(disabled_probe.ok);
        assert!(mgr.list_aggregated_tools().is_empty());
        assert!(!mgr.stdio_sessions.lock().await.contains_key("ext_py_disabled"));

        let _ = std::fs::remove_file(&script_path);
    }

    #[tokio::test]
    async fn streamable_http_external_mcp_probe_and_call() {
        let state = McpGatewayState::new();
        let app = build_router(state);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let srv = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        let spec = ExternalMcpServerSpec {
            id: "ext_http".into(),
            name: "Remote Echo".into(),
            transport: "streamable_http".into(),
            endpoint_or_command: format!("http://{addr}/mcp"),
            env: BTreeMap::new(),
            enabled: true,
        };
        let mgr = ExternalMcpManager::new();
        let probe = mgr.probe(&spec).await;
        assert!(probe.ok, "http probe failed: {:?}", probe.error);
        assert!(probe.tools.iter().any(|t| t.name == "mateone_echo"));

        let call = mgr
            .call_tool_on_server(&spec, "mateone_echo", json!({ "message": "hi http" }))
            .await
            .expect("http tool call");
        assert_eq!(call.content[0].text, "hi http");

        let _ = JsonRpcRequest {
            jsonrpc: "2.0".into(),
            id: None,
            method: "ping".into(),
            params: None,
        };
        srv.abort();
    }
}
