use std::collections::{BTreeMap, HashMap};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use chrono::Utc;
use mateone_ops_platform::enforce_private_file_permissions;
use mateone_collections::RwLock;
use reqwest::{header::HeaderMap, header::HeaderName, header::HeaderValue, Method};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::process::Command;
use uuid::Uuid;

use crate::server::RuntimeAppState;

const MAX_RESPONSE_BYTES: usize = 2 * 1024 * 1024;
const MAX_HISTORY_ENTRIES: usize = 100;
const MAX_LOG_FILE_TAIL_BYTES: u64 = 512 * 1024;
const CLI_TIMEOUT_SECS: u64 = 8;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiAssertionSpec {
    pub kind: String,
    #[serde(default)]
    pub target: Option<String>,
    #[serde(default)]
    pub expected: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiAssertionResult {
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    pub expected: Value,
    pub actual: Value,
    pub passed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiHistoryEntry {
    pub id: String,
    pub ts_ms: i64,
    pub method: String,
    pub url: String,
    pub status: u16,
    pub elapsed_ms: u64,
    pub size_bytes: usize,
    pub headers: BTreeMap<String, String>,
    pub assertions_passed: usize,
    pub assertions_total: usize,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiStudioState {
    #[serde(default)]
    pub collections: Vec<Value>,
    #[serde(default)]
    pub environments: Vec<Value>,
    #[serde(default)]
    pub history: Vec<ApiHistoryEntry>,
}

pub struct WorkbenchRuntime {
    state_path: PathBuf,
    api_state: RwLock<ApiStudioState>,
    http: reqwest::Client,
}

impl WorkbenchRuntime {
    pub fn open_beside(store_db_path: &Path) -> Self {
        let base_dir = store_db_path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join("workbench");
        let _ = fs::create_dir_all(&base_dir);
        let state_path = base_dir.join("api_studio.json");
        let loaded = fs::read_to_string(&state_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<ApiStudioState>(&raw).ok())
            .unwrap_or_default();
        let http = reqwest::Client::builder()
            .user_agent("MateOne-ApiStudio/0.3.3")
            .redirect(reqwest::redirect::Policy::limited(5))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            state_path,
            api_state: RwLock::new(loaded),
            http,
        }
    }

    fn persist_locked(&self, state: &ApiStudioState) -> Result<(), String> {
        if let Some(parent) = self.state_path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let body = serde_json::to_vec_pretty(state).map_err(|e| e.to_string())?;
        fs::write(&self.state_path, body).map_err(|e| e.to_string())?;
        let _ = enforce_private_file_permissions(&self.state_path);
        Ok(())
    }

    fn push_history(&self, entry: ApiHistoryEntry) {
        let mut guard = self.api_state.write();
        guard.history.insert(0, entry);
        guard.history.truncate(MAX_HISTORY_ENTRIES);
        let _ = self.persist_locked(&guard);
    }
}

pub fn workbench_routes() -> Router<RuntimeAppState> {
    Router::new()
        .route("/v1/workbench/api/send", post(api_send))
        .route("/v1/workbench/api/parse-curl", post(api_parse_curl))
        .route(
            "/v1/workbench/api/state",
            get(api_get_state).put(api_put_state),
        )
        .route(
            "/v1/workbench/containers/docker/overview",
            get(docker_overview),
        )
        .route("/v1/workbench/containers/docker/action", post(docker_action))
        .route("/v1/workbench/containers/k8s/overview", get(k8s_overview))
        .route("/v1/workbench/containers/k8s/logs", get(k8s_logs))
        .route("/v1/workbench/ports", get(list_ports))
        .route("/v1/workbench/ports/kill", post(kill_port))
        .route("/v1/workbench/logs/query", post(query_logs))
}

fn json_err(status: StatusCode, msg: impl Into<String>) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "error": msg.into() })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApiSendReq {
    #[serde(default = "default_get")]
    method: String,
    url: String,
    #[serde(default)]
    headers: HashMap<String, String>,
    #[serde(default)]
    query_params: HashMap<String, String>,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    timeout_ms: Option<u64>,
    #[serde(default)]
    env_vars: HashMap<String, String>,
    #[serde(default)]
    assertions: Vec<ApiAssertionSpec>,
}

fn default_get() -> String {
    "GET".to_string()
}

fn interpolate_vars(input: &str, vars: &HashMap<String, String>) -> String {
    if vars.is_empty() || !input.contains("{{") {
        return input.to_string();
    }
    let mut out = input.to_string();
    for (k, v) in vars {
        let key = k.trim();
        if !key.is_empty() {
            out = out.replace(&format!("{{{{{key}}}}}"), v);
        }
    }
    out
}

fn redact_headers_for_history(headers: &HashMap<String, String>) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    for (k, v) in headers {
        let lower = k.trim().to_ascii_lowercase();
        let redacted = matches!(
            lower.as_str(),
            "authorization" | "cookie" | "set-cookie" | "x-api-key" | "proxy-authorization"
        );
        out.insert(
            k.clone(),
            if redacted {
                "***REDACTED***".to_string()
            } else {
                v.clone()
            },
        );
    }
    out
}

fn append_query_params(url: &str, params: &HashMap<String, String>, env: &HashMap<String, String>) -> String {
    if params.is_empty() {
        return url.to_string();
    }
    let mut pairs = Vec::new();
    for (k, v) in params {
        let kk = interpolate_vars(k.trim(), env);
        if kk.is_empty() {
            continue;
        }
        let vv = interpolate_vars(v, env);
        pairs.push(format!("{}={}", pct_encode(&kk), pct_encode(&vv)));
    }
    if pairs.is_empty() {
        return url.to_string();
    }
    let sep = if url.contains('?') { '&' } else { '?' };
    format!("{url}{sep}{}", pairs.join("&"))
}

fn pct_encode(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for b in raw.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push('%');
            out.push_str(&format!("{b:02X}"));
        }
    }
    out
}

fn json_dot_path<'a>(root: &'a Value, path: &str) -> Option<&'a Value> {
    let mut cur = root;
    for seg in path.trim().trim_start_matches("$.").split('.') {
        let s = seg.trim();
        if s.is_empty() {
            continue;
        }
        match cur {
            Value::Object(map) => {
                cur = map.get(s)?;
            }
            Value::Array(arr) => {
                let idx = s.parse::<usize>().ok()?;
                cur = arr.get(idx)?;
            }
            _ => return None,
        }
    }
    Some(cur)
}

fn json_val_to_cmp_string(val: &Value) -> String {
    match val {
        Value::String(s) => s.clone(),
        Value::Null => "null".to_string(),
        other => other.to_string(),
    }
}

fn evaluate_assertions(
    specs: &[ApiAssertionSpec],
    status: u16,
    elapsed_ms: u64,
    body: &str,
    parsed_json: Option<&Value>,
) -> Vec<ApiAssertionResult> {
    let mut results = Vec::with_capacity(specs.len());
    for spec in specs {
        let kind = spec.kind.trim().to_ascii_lowercase();
        let (actual, passed) = match kind.as_str() {
            "status_equals" => {
                let exp = spec
                    .expected
                    .as_u64()
                    .or_else(|| spec.expected.as_str().and_then(|s| s.trim().parse().ok()));
                (json!(status), exp == Some(u64::from(status)))
            }
            "max_latency_ms" => {
                let exp = spec
                    .expected
                    .as_u64()
                    .or_else(|| spec.expected.as_str().and_then(|s| s.trim().parse().ok()));
                (json!(elapsed_ms), exp.is_some_and(|max| elapsed_ms <= max))
            }
            "body_contains" => {
                let needle = json_val_to_cmp_string(&spec.expected);
                let ok = !needle.is_empty() && body.contains(&needle);
                (json!(ok), ok)
            }
            "json_path_equals" => {
                let path = spec.target.as_deref().unwrap_or("");
                let actual_opt = parsed_json.and_then(|j| json_dot_path(j, path));
                match actual_opt {
                    Some(v) => {
                        let exp_s = json_val_to_cmp_string(&spec.expected);
                        let act_s = json_val_to_cmp_string(v);
                        (v.clone(), act_s == exp_s)
                    }
                    None => (Value::Null, false),
                }
            }
            _ => (json!("unsupported assertion kind"), false),
        };
        results.push(ApiAssertionResult {
            kind,
            target: spec.target.clone(),
            expected: spec.expected.clone(),
            actual,
            passed,
        });
    }
    results
}

fn build_outgoing_headers(
    headers: &HashMap<String, String>,
    env_vars: &HashMap<String, String>,
) -> HeaderMap {
    let mut header_map = HeaderMap::new();
    for (k, v) in headers {
        let kk = k.trim();
        if kk.is_empty() {
            continue;
        }
        // Let reqwest negotiate gzip/deflate automatically so pasted browser
        // headers like `Accept-Encoding: gzip, deflate, br` never return raw
        // compressed bytes that the client cannot decompress.
        if kk.eq_ignore_ascii_case("accept-encoding") {
            continue;
        }
        let vv = interpolate_vars(v, env_vars);
        if let (Ok(hn), Ok(hv)) = (
            HeaderName::from_bytes(kk.as_bytes()),
            HeaderValue::from_str(&vv),
        ) {
            header_map.insert(hn, hv);
        }
    }
    header_map
}

async fn api_send(
    State(state): State<RuntimeAppState>,
    Json(req): Json<ApiSendReq>,
) -> impl IntoResponse {
    let raw_url = interpolate_vars(req.url.trim(), &req.env_vars);
    let url = append_query_params(&raw_url, &req.query_params, &req.env_vars);
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return json_err(
            StatusCode::BAD_REQUEST,
            "Only http:// and https:// URLs are supported",
        );
    }
    let method_str = req.method.trim().to_ascii_uppercase();
    let Ok(method) = Method::from_bytes(method_str.as_bytes()) else {
        return json_err(StatusCode::BAD_REQUEST, format!("Invalid HTTP method: {method_str}"));
    };

    let header_map = build_outgoing_headers(&req.headers, &req.env_vars);

    let timeout_ms = req.timeout_ms.unwrap_or(15_000).clamp(1_000, 30_000);
    let mut builder = state
        .workbench
        .http
        .request(method, &url)
        .timeout(Duration::from_millis(timeout_ms))
        .headers(header_map);

    if let Some(ref b) = req.body {
        let interp_body = interpolate_vars(b, &req.env_vars);
        if !interp_body.is_empty() && !matches!(method_str.as_str(), "GET" | "HEAD") {
            builder = builder.body(interp_body);
        }
    }

    let start = Instant::now();
    let resp = match builder.send().await {
        Ok(r) => r,
        Err(e) => {
            return json_err(
                StatusCode::BAD_GATEWAY,
                format!("HTTP request failed: {e}"),
            );
        }
    };

    let status = resp.status();
    let status_u16 = status.as_u16();
    let status_text = status.canonical_reason().unwrap_or("").to_string();
    let mut resp_headers = BTreeMap::new();
    for (k, v) in resp.headers() {
        resp_headers.insert(
            k.as_str().to_string(),
            v.to_str().unwrap_or("<binary>").to_string(),
        );
    }

    let bytes = match resp.bytes().await {
        Ok(b) => b,
        Err(e) => {
            return json_err(
                StatusCode::BAD_GATEWAY,
                format!("Failed to read response body: {e}"),
            );
        }
    };
    let elapsed_ms = start.elapsed().as_millis() as u64;
    let total_bytes = bytes.len();
    let truncated = total_bytes > MAX_RESPONSE_BYTES;
    let slice = if truncated {
        &bytes[..MAX_RESPONSE_BYTES]
    } else {
        &bytes[..]
    };
    let body_text = String::from_utf8_lossy(slice).into_owned();
    let parsed_json: Option<Value> = serde_json::from_str(&body_text).ok();
    let is_json = parsed_json.is_some();

    let assertions = evaluate_assertions(
        &req.assertions,
        status_u16,
        elapsed_ms,
        &body_text,
        parsed_json.as_ref(),
    );
    let passed_count = assertions.iter().filter(|a| a.passed).count();

    state.workbench.push_history(ApiHistoryEntry {
        id: format!("req-{}", Uuid::new_v4().simple()),
        ts_ms: Utc::now().timestamp_millis(),
        method: method_str,
        url,
        status: status_u16,
        elapsed_ms,
        size_bytes: total_bytes,
        headers: redact_headers_for_history(&req.headers),
        assertions_passed: passed_count,
        assertions_total: assertions.len(),
    });

    (
        StatusCode::OK,
        Json(json!({
            "status": status_u16,
            "statusText": status_text,
            "elapsedMs": elapsed_ms,
            "sizeBytes": total_bytes,
            "truncated": truncated,
            "headers": resp_headers,
            "body": body_text,
            "isJson": is_json,
            "assertions": assertions,
        })),
    )
}

#[derive(Debug, Deserialize)]
struct ParseCurlReq {
    curl: String,
}

fn tokenize_curl(input: &str) -> Vec<String> {
    let joined = input
        .replace("\\\r\n", " ")
        .replace("\\\n", " ");
    let mut tokens = Vec::new();
    let mut cur = String::new();
    let mut quote: Option<char> = None;
    let mut chars = joined.chars().peekable();
    while let Some(ch) = chars.next() {
        match quote {
            Some(q) => {
                if ch == q {
                    quote = None;
                } else if q == '"' && ch == '\\' {
                    if let Some(next) = chars.next() {
                        cur.push(next);
                    }
                } else {
                    cur.push(ch);
                }
            }
            None => {
                if ch == '\'' || ch == '"' {
                    quote = Some(ch);
                } else if ch == '\\' {
                    if let Some(next) = chars.next() {
                        cur.push(next);
                    }
                } else if ch.is_whitespace() {
                    if !cur.is_empty() {
                        tokens.push(std::mem::take(&mut cur));
                    }
                } else {
                    cur.push(ch);
                }
            }
        }
    }
    if !cur.is_empty() {
        tokens.push(cur);
    }
    tokens
}

pub fn parse_curl_command(raw: &str) -> Result<Value, String> {
    let tokens = tokenize_curl(raw);
    if tokens.is_empty() {
        return Err("Empty cURL command".to_string());
    }
    let mut i = if tokens[0].eq_ignore_ascii_case("curl") {
        1
    } else {
        0
    };
    let mut method: Option<String> = None;
    let mut url: Option<String> = None;
    let mut headers: BTreeMap<String, String> = BTreeMap::new();
    let mut data_parts: Vec<String> = Vec::new();
    let mut force_get = false;

    while i < tokens.len() {
        let tok = tokens[i].as_str();
        match tok {
            "-X" | "--request" => {
                if let Some(v) = tokens.get(i + 1) {
                    method = Some(v.to_ascii_uppercase());
                    i += 1;
                }
            }
            "-H" | "--header" => {
                if let Some(h) = tokens.get(i + 1) {
                    if let Some((k, v)) = h.split_once(':') {
                        headers.insert(k.trim().to_string(), v.trim().to_string());
                    }
                    i += 1;
                }
            }
            "-b" | "--cookie" => {
                if let Some(v) = tokens.get(i + 1) {
                    headers.insert("Cookie".to_string(), v.clone());
                    i += 1;
                }
            }
            "-A" | "--user-agent" => {
                if let Some(v) = tokens.get(i + 1) {
                    headers.insert("User-Agent".to_string(), v.clone());
                    i += 1;
                }
            }
            "--compressed" | "-s" | "--silent" | "-S" | "--show-error" | "-L" | "--location"
            | "-k" | "--insecure" => {}
            "-d" | "--data" | "--data-raw" | "--data-binary" | "--data-urlencode" => {
                if let Some(d) = tokens.get(i + 1) {
                    data_parts.push(d.clone());
                    i += 1;
                }
            }
            "-G" | "--get" => {
                force_get = true;
            }
            "--url" => {
                if let Some(u) = tokens.get(i + 1) {
                    url = Some(u.clone());
                    i += 1;
                }
            }
            other if other.starts_with("http://") || other.starts_with("https://") => {
                if url.is_none() {
                    url = Some(other.to_string());
                }
            }
            _ => {}
        }
        i += 1;
    }

    let resolved_url = url.ok_or_else(|| "No http(s) URL found in cURL command".to_string())?;
    let body = if data_parts.is_empty() {
        None
    } else {
        Some(data_parts.join("&"))
    };
    let resolved_method = if force_get {
        "GET".to_string()
    } else if let Some(m) = method {
        m
    } else if body.is_some() {
        "POST".to_string()
    } else {
        "GET".to_string()
    };

    Ok(json!({
        "method": resolved_method,
        "url": resolved_url,
        "headers": headers,
        "body": body.unwrap_or_default(),
    }))
}

async fn api_parse_curl(Json(req): Json<ParseCurlReq>) -> impl IntoResponse {
    match parse_curl_command(&req.curl) {
        Ok(val) => (StatusCode::OK, Json(val)),
        Err(e) => json_err(StatusCode::BAD_REQUEST, e),
    }
}

async fn api_get_state(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    let snapshot = state.workbench.api_state.read().clone();
    (StatusCode::OK, Json(json!(snapshot)))
}

async fn api_put_state(
    State(state): State<RuntimeAppState>,
    Json(next): Json<ApiStudioState>,
) -> impl IntoResponse {
    let mut guard = state.workbench.api_state.write();
    let mut capped = next;
    capped.history.truncate(MAX_HISTORY_ENTRIES);
    if let Err(e) = state.workbench.persist_locked(&capped) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, e);
    }
    *guard = capped.clone();
    (StatusCode::OK, Json(json!(capped)))
}

fn is_valid_container_id(id: &str) -> bool {
    let bytes = id.as_bytes();
    if bytes.is_empty() || bytes.len() > 128 {
        return false;
    }
    bytes[0].is_ascii_alphanumeric()
        && bytes
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-'))
}

fn is_valid_k8s_ns(ns: &str) -> bool {
    let bytes = ns.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 63
        && bytes
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
}

fn is_valid_k8s_pod(pod: &str) -> bool {
    let bytes = pod.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 253
        && (bytes[0].is_ascii_lowercase() || bytes[0].is_ascii_digit())
        && bytes
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'-'))
}

async fn run_cli(program: &str, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new(program);
    cmd.args(args).kill_on_drop(true);
    let output = tokio::time::timeout(Duration::from_secs(CLI_TIMEOUT_SECS), cmd.output())
        .await
        .map_err(|_| format!("{program} timed out after {CLI_TIMEOUT_SECS}s"))?
        .map_err(|e| format!("{program} unavailable: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let detail = if !stderr.is_empty() { stderr } else { stdout };
        return Err(if detail.is_empty() {
            format!("{program} exited with {}", output.status)
        } else {
            detail
        });
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

fn parse_json_lines(raw: &str) -> Vec<Value> {
    raw.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .collect()
}

async fn docker_overview() -> impl IntoResponse {
    let ps_res = run_cli("docker", &["ps", "-a", "--format", "{{json .}}"]).await;
    let ps_out = match ps_res {
        Ok(s) => s,
        Err(reason) => {
            return (
                StatusCode::OK,
                Json(json!({
                    "available": false,
                    "reason": reason,
                    "containers": [],
                    "images": [],
                    "composeStacks": [],
                })),
            );
        }
    };
    let containers = parse_json_lines(&ps_out);
    let images = run_cli("docker", &["images", "--format", "{{json .}}"])
        .await
        .map(|s| parse_json_lines(&s))
        .unwrap_or_default();
    let compose_stacks = run_cli("docker", &["compose", "ls", "--format", "json"])
        .await
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default();

    (
        StatusCode::OK,
        Json(json!({
            "available": true,
            "containers": containers,
            "images": images,
            "composeStacks": compose_stacks,
        })),
    )
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DockerActionReq {
    container_id: String,
    action: String,
    #[serde(default)]
    tail: Option<usize>,
}

async fn docker_action(Json(req): Json<DockerActionReq>) -> impl IntoResponse {
    let cid = req.container_id.trim();
    if !is_valid_container_id(cid) {
        return json_err(StatusCode::BAD_REQUEST, "Invalid container ID");
    }
    let act = req.action.trim().to_ascii_lowercase();
    let res = match act.as_str() {
        "start" | "stop" | "restart" => run_cli("docker", &[act.as_str(), cid]).await,
        "logs" => {
            let tail = req.tail.unwrap_or(200).clamp(10, 500).to_string();
            run_cli("docker", &["logs", "--tail", &tail, "--timestamps", cid]).await
        }
        _ => {
            return json_err(
                StatusCode::BAD_REQUEST,
                "Unsupported action (expected start|stop|restart|logs)",
            );
        }
    };
    match res {
        Ok(out) => (
            StatusCode::OK,
            Json(json!({ "ok": true, "output": out, "error": null })),
        ),
        Err(err) => (
            StatusCode::OK,
            Json(json!({ "ok": false, "output": "", "error": err })),
        ),
    }
}

#[derive(Debug, Default, Deserialize)]
struct K8sOverviewQuery {
    #[serde(default)]
    namespace: Option<String>,
}

async fn k8s_overview(Query(q): Query<K8sOverviewQuery>) -> impl IntoResponse {
    let ns_opt = q
        .namespace
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all");
    if let Some(ns) = ns_opt {
        if !is_valid_k8s_ns(ns) {
            return json_err(StatusCode::BAD_REQUEST, "Invalid Kubernetes namespace");
        }
    }

    let ctx = match run_cli("kubectl", &["config", "current-context"]).await {
        Ok(c) => c.trim().to_string(),
        Err(reason) => {
            return (
                StatusCode::OK,
                Json(json!({
                    "available": false,
                    "reason": reason,
                    "context": null,
                    "namespaces": [],
                    "pods": [],
                    "deployments": [],
                })),
            );
        }
    };

    let namespaces: Vec<String> = run_cli("kubectl", &["get", "namespaces", "-o", "json"])
        .await
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| {
            v.get("items")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|it| it.pointer("/metadata/name").and_then(Value::as_str))
                        .map(ToString::to_string)
                        .collect()
                })
        })
        .unwrap_or_default();

    let pods_out = match ns_opt {
        Some(ns) => run_cli("kubectl", &["get", "pods", "-n", ns, "-o", "json"]).await,
        None => run_cli("kubectl", &["get", "pods", "-A", "-o", "json"]).await,
    };
    let pods_json = match pods_out {
        Ok(s) => s,
        Err(reason) => {
            return (
                StatusCode::OK,
                Json(json!({
                    "available": false,
                    "reason": reason,
                    "context": ctx,
                    "namespaces": namespaces,
                    "pods": [],
                    "deployments": [],
                })),
            );
        }
    };

    let pods: Vec<Value> = serde_json::from_str::<Value>(&pods_json)
        .ok()
        .and_then(|v| v.get("items").and_then(Value::as_array).cloned())
        .unwrap_or_default()
        .into_iter()
        .map(|item| {
            let name = item.pointer("/metadata/name").and_then(Value::as_str).unwrap_or("");
            let namespace = item
                .pointer("/metadata/namespace")
                .and_then(Value::as_str)
                .unwrap_or("default");
            let phase = item.pointer("/status/phase").and_then(Value::as_str).unwrap_or("Unknown");
            let node = item.pointer("/spec/nodeName").and_then(Value::as_str).unwrap_or("");
            let restarts: u64 = item
                .pointer("/status/containerStatuses")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|c| c.get("restartCount").and_then(Value::as_u64))
                        .sum()
                })
                .unwrap_or(0);
            json!({
                "name": name,
                "namespace": namespace,
                "phase": phase,
                "node": node,
                "restarts": restarts,
            })
        })
        .collect();

    let dep_out = match ns_opt {
        Some(ns) => run_cli("kubectl", &["get", "deployments", "-n", ns, "-o", "json"]).await,
        None => run_cli("kubectl", &["get", "deployments", "-A", "-o", "json"]).await,
    };
    let deployments: Vec<Value> = dep_out
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.get("items").and_then(Value::as_array).cloned())
        .unwrap_or_default()
        .into_iter()
        .map(|item| {
            let name = item.pointer("/metadata/name").and_then(Value::as_str).unwrap_or("");
            let namespace = item
                .pointer("/metadata/namespace")
                .and_then(Value::as_str)
                .unwrap_or("default");
            let desired = item.pointer("/spec/replicas").and_then(Value::as_u64).unwrap_or(0);
            let ready = item
                .pointer("/status/readyReplicas")
                .and_then(Value::as_u64)
                .unwrap_or(0);
            json!({
                "name": name,
                "namespace": namespace,
                "desired": desired,
                "ready": ready,
            })
        })
        .collect();

    (
        StatusCode::OK,
        Json(json!({
            "available": true,
            "context": ctx,
            "namespaces": namespaces,
            "pods": pods,
            "deployments": deployments,
        })),
    )
}

#[derive(Debug, Deserialize)]
struct K8sLogsQuery {
    namespace: String,
    pod: String,
    #[serde(default)]
    tail: Option<usize>,
}

async fn k8s_logs(Query(q): Query<K8sLogsQuery>) -> impl IntoResponse {
    let ns = q.namespace.trim();
    let pod = q.pod.trim();
    if !is_valid_k8s_ns(ns) || !is_valid_k8s_pod(pod) {
        return json_err(StatusCode::BAD_REQUEST, "Invalid namespace or pod name");
    }
    let tail = q.tail.unwrap_or(200).clamp(10, 500);
    let tail_arg = format!("--tail={tail}");
    match run_cli("kubectl", &["logs", "-n", ns, pod, &tail_arg, "--timestamps"]).await {
        Ok(out) => (StatusCode::OK, Json(json!({ "ok": true, "output": out }))),
        Err(err) => json_err(StatusCode::BAD_GATEWAY, err),
    }
}

async fn list_ports() -> impl IntoResponse {
    match tokio::task::spawn_blocking(|| crate::port_scanner::scan_listening_ports(None)).await {
        Ok(res) => (StatusCode::OK, Json(json!(res))),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

#[derive(Debug, Deserialize)]
struct KillPortReq {
    pid: u32,
    port: u16,
    #[serde(default)]
    confirmed: bool,
}

async fn kill_port(Json(req): Json<KillPortReq>) -> impl IntoResponse {
    if !req.confirmed {
        return json_err(
            StatusCode::BAD_REQUEST,
            "Explicit confirmation (confirmed: true) is required to terminate a process",
        );
    }
    let pid = req.pid;
    let port = req.port;
    match tokio::task::spawn_blocking(move || crate::port_scanner::kill_listening_port(pid, port))
        .await
    {
        Ok(Ok(res)) => (StatusCode::OK, Json(json!(res))),
        Ok(Err(err)) => json_err(StatusCode::BAD_REQUEST, err),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

fn is_safe_log_file_path(raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err("Invalid log file path".to_string());
    }
    let norm = trimmed.replace('\\', "/").to_ascii_lowercase();
    let blocked = [
        "/.ssh/",
        "/keychains/",
        "/.mateone/db/audit.db",
        "/.mateone/db/connections.json",
        "/.mateone/ssh/",
        "/etc/passwd",
        "/etc/shadow",
        "/login data",
        "/cookies",
        "/key4.db",
        "/logins.json",
        "/system32/config/sam",
    ];
    for frag in blocked {
        if norm.contains(frag) {
            return Err(format!("Blocked sensitive log path matching '{frag}'"));
        }
    }
    let path = PathBuf::from(trimmed);
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if !matches!(ext.as_str(), "log" | "txt" | "jsonl" | "ndjson" | "out" | "err") {
        return Err("Only .log, .txt, .jsonl, .ndjson, .out, .err files are allowed".to_string());
    }
    Ok(path)
}

fn read_file_tail(path: &Path, max_bytes: u64) -> Result<String, String> {
    let mut file = File::open(path).map_err(|e| format!("Cannot open log file: {e}"))?;
    let len = file.metadata().map_err(|e| e.to_string())?.len();
    if len > max_bytes {
        file.seek(SeekFrom::End(-(max_bytes as i64)))
            .map_err(|e| e.to_string())?;
    }
    let mut buf = Vec::new();
    file.read_to_end(&mut buf).map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LogsQueryReq {
    source: String,
    #[serde(default)]
    target: Option<String>,
    #[serde(default)]
    namespace: Option<String>,
    #[serde(default)]
    level: Option<String>,
    #[serde(default)]
    search: Option<String>,
    #[serde(default)]
    trace_id: Option<String>,
    #[serde(default)]
    limit: Option<usize>,
}

fn detect_log_level(line: &str, json_obj: Option<&Value>) -> &'static str {
    if let Some(lv) = json_obj
        .and_then(|v| v.get("level").or_else(|| v.get("severity")))
        .and_then(Value::as_str)
    {
        let u = lv.to_ascii_uppercase();
        if u.contains("ERR") || u.contains("FATAL") || u.contains("CRIT") || u.contains("PANIC") {
            return "ERROR";
        }
        if u.contains("WARN") {
            return "WARN";
        }
        if u.contains("DEBUG") || u.contains("TRACE") {
            return "DEBUG";
        }
        return "INFO";
    }
    let upper = line.to_ascii_uppercase();
    if upper.contains("ERROR") || upper.contains("FATAL") || upper.contains("PANIC") || upper.contains("EXCEPTION") {
        "ERROR"
    } else if upper.contains("WARN") {
        "WARN"
    } else if upper.contains("DEBUG") || upper.contains("TRACE") {
        "DEBUG"
    } else {
        "INFO"
    }
}

fn extract_trace_id(line: &str, json_obj: Option<&Value>) -> Option<String> {
    if let Some(v) = json_obj {
        for key in ["traceId", "trace_id", "requestId", "request_id", "correlationId"] {
            if let Some(s) = v.get(key).and_then(Value::as_str).filter(|s| !s.is_empty()) {
                return Some(s.to_string());
            }
        }
    }
    for prefix in ["traceId=", "trace_id=", "request_id=", "requestId="] {
        if let Some(pos) = line.find(prefix) {
            let rest = &line[pos + prefix.len()..];
            let tok: String = rest
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
                .collect();
            if !tok.is_empty() {
                return Some(tok);
            }
        }
    }
    None
}

async fn query_logs(
    State(state): State<RuntimeAppState>,
    Json(req): Json<LogsQueryReq>,
) -> impl IntoResponse {
    let source = req.source.trim().to_ascii_lowercase();
    let limit = req.limit.unwrap_or(200).clamp(10, 500);
    let raw_lines: Vec<String> = match source.as_str() {
        "db_audit" => {
            let entries = state
                .db_ops
                .audit
                .as_ref()
                .map(|a| a.list(req.target.as_deref(), limit))
                .unwrap_or_default();
            entries
                .into_iter()
                .map(|e| {
                    let sev = if e.decision.contains("block")
                        || e.decision.contains("reject")
                        || e.error.is_some()
                    {
                        "ERROR"
                    } else if e.decision == "prod_write_unlocked" {
                        "WARN"
                    } else {
                        "INFO"
                    };
                    json!({
                        "ts": chrono::DateTime::from_timestamp_millis(e.ts_ms)
                            .map(|d| d.to_rfc3339())
                            .unwrap_or_default(),
                        "level": sev,
                        "actor": e.actor,
                        "connection": e.connection_name,
                        "environment": e.environment,
                        "action": e.action,
                        "decision": e.decision,
                        "maskedCount": e.masked_count,
                        "sqlPreview": e.sql_preview,
                        "error": e.error,
                        "traceId": e.sql_hash,
                    })
                    .to_string()
                })
                .collect()
        }
        "docker" => {
            let cid = req.target.as_deref().unwrap_or("").trim();
            if !is_valid_container_id(cid) {
                return json_err(StatusCode::BAD_REQUEST, "Invalid Docker container ID");
            }
            let tail = limit.to_string();
            match run_cli("docker", &["logs", "--tail", &tail, "--timestamps", cid]).await {
                Ok(out) => out.lines().map(ToString::to_string).collect(),
                Err(e) => return json_err(StatusCode::BAD_GATEWAY, e),
            }
        }
        "k8s" => {
            let ns = req.namespace.as_deref().unwrap_or("default").trim();
            let pod = req.target.as_deref().unwrap_or("").trim();
            if !is_valid_k8s_ns(ns) || !is_valid_k8s_pod(pod) {
                return json_err(StatusCode::BAD_REQUEST, "Invalid namespace or pod name");
            }
            let tail_arg = format!("--tail={limit}");
            match run_cli("kubectl", &["logs", "-n", ns, pod, &tail_arg, "--timestamps"]).await {
                Ok(out) => out.lines().map(ToString::to_string).collect(),
                Err(e) => return json_err(StatusCode::BAD_GATEWAY, e),
            }
        }
        "file" => {
            let target = req.target.as_deref().unwrap_or("");
            let path = match is_safe_log_file_path(target) {
                Ok(p) => p,
                Err(e) => return json_err(StatusCode::FORBIDDEN, e),
            };
            let content = match tokio::task::spawn_blocking(move || {
                read_file_tail(&path, MAX_LOG_FILE_TAIL_BYTES)
            })
            .await
            {
                Ok(Ok(c)) => c,
                Ok(Err(e)) => return json_err(StatusCode::BAD_REQUEST, e),
                Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
            };
            content.lines().map(ToString::to_string).collect()
        }
        _ => {
            return json_err(
                StatusCode::BAD_REQUEST,
                "Unsupported log source (docker|k8s|db_audit|file)",
            );
        }
    };

    let level_filter = req
        .level
        .as_deref()
        .map(|s| s.trim().to_ascii_uppercase())
        .filter(|s| !s.is_empty() && s != "ALL");
    let search_filter = req
        .search
        .as_deref()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty());
    let trace_filter = req
        .trace_id
        .as_deref()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty());

    let mut entries = Vec::new();
    for line in raw_lines {
        if line.trim().is_empty() {
            continue;
        }
        let parsed_json: Option<Value> = line
            .find('{')
            .and_then(|idx| serde_json::from_str::<Value>(&line[idx..]).ok())
            .filter(Value::is_object);
        let level = detect_log_level(&line, parsed_json.as_ref());
        if let Some(ref want) = level_filter {
            if level != want {
                continue;
            }
        }
        let trace_id = extract_trace_id(&line, parsed_json.as_ref());
        if let Some(ref want_tid) = trace_filter {
            let hit = trace_id
                .as_deref()
                .is_some_and(|t| t.to_ascii_lowercase().contains(want_tid))
                || line.to_ascii_lowercase().contains(want_tid);
            if !hit {
                continue;
            }
        }
        if let Some(ref needle) = search_filter {
            if !line.to_ascii_lowercase().contains(needle) {
                continue;
            }
        }
        let ts = parsed_json
            .as_ref()
            .and_then(|v| v.get("ts").or_else(|| v.get("timestamp")).or_else(|| v.get("time")))
            .and_then(Value::as_str)
            .map(ToString::to_string)
            .or_else(|| {
                let first = line.split_whitespace().next()?;
                if first.len() >= 19 && first.contains('T') {
                    Some(first.to_string())
                } else {
                    None
                }
            });
        entries.push(json!({
            "ts": ts,
            "level": level,
            "raw": line,
            "json": parsed_json,
            "traceId": trace_id,
        }));
    }

    let total_matched = entries.len();
    if entries.len() > limit {
        entries.drain(0..entries.len() - limit);
    }

    (
        StatusCode::OK,
        Json(json!({
            "source": source,
            "totalMatched": total_matched,
            "entries": entries,
        })),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_chrome_devtools_curl_with_cookie_ua_and_compressed() {
        let curl = "curl 'https://postman-echo.com/post' \\\n  -H 'Content-Type: application/json' \\\n  -H 'Accept-Encoding: gzip, deflate, br' \\\n  -b 'session=mateone_qa' \\\n  -A 'CustomAgent/1.0' \\\n  --compressed -s -L -k \\\n  --data-raw '{\"tool\":\"mateone\",\"ok\":true}'";
        let parsed = parse_curl_command(curl).expect("curl should parse");
        assert_eq!(parsed["method"], "POST");
        assert_eq!(parsed["url"], "https://postman-echo.com/post");
        assert_eq!(parsed["headers"]["Cookie"], "session=mateone_qa");
        assert_eq!(parsed["headers"]["User-Agent"], "CustomAgent/1.0");
        assert_eq!(parsed["headers"]["Content-Type"], "application/json");
        assert_eq!(parsed["body"], "{\"tool\":\"mateone\",\"ok\":true}");
    }

    #[test]
    fn strips_accept_encoding_header_so_reqwest_decompresses_cleanly() {
        let mut headers = HashMap::new();
        headers.insert("Accept-Encoding".to_string(), "gzip, deflate, br".to_string());
        headers.insert("User-Agent".to_string(), "CustomAgent/1.0".to_string());
        headers.insert("Authorization".to_string(), "Bearer {{TOK}}".to_string());
        let mut env = HashMap::new();
        env.insert("TOK".to_string(), "abc123".to_string());

        let out = build_outgoing_headers(&headers, &env);
        assert!(out.get("accept-encoding").is_none());
        assert_eq!(out.get("user-agent").unwrap(), "CustomAgent/1.0");
        assert_eq!(out.get("authorization").unwrap(), "Bearer abc123");
    }
}
