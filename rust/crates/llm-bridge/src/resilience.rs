use std::collections::HashSet;
use std::error::Error as StdError;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use axum::http::{HeaderMap, StatusCode};
use serde::Serialize;
use serde_json::{json, Value};

pub const UPSTREAM_LOOPBACK_REFUSED_CODE: &str = "upstream_loopback_refused";
pub const UPSTREAM_CONNECT_TIMEOUT_CODE: &str = "upstream_connect_timeout";
pub const UPSTREAM_UNREACHABLE_CODE: &str = "upstream_unreachable";

/// Shared atomic resilience counters exposed on `/metrics`.
#[derive(Debug, Default)]
pub struct BridgeResilienceMetrics {
    pub upstream_retries: AtomicU64,
    pub loopback_refused: AtomicU64,
    pub tool_id_rewrites: AtomicU64,
    pub reasoning_recoveries: AtomicU64,
}

#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BridgeResilienceSnapshot {
    pub upstream_retries: u64,
    pub loopback_refused: u64,
    pub tool_id_rewrites: u64,
    pub reasoning_recoveries: u64,
}

impl BridgeResilienceMetrics {
    pub fn inc_upstream_retry(&self) {
        self.upstream_retries.fetch_add(1, Ordering::Relaxed);
    }

    pub fn inc_loopback_refused(&self) {
        self.loopback_refused.fetch_add(1, Ordering::Relaxed);
    }

    pub fn inc_tool_id_rewrite(&self, count: u64) {
        if count > 0 {
            self.tool_id_rewrites.fetch_add(count, Ordering::Relaxed);
        }
    }

    pub fn inc_reasoning_recovery(&self) {
        self.reasoning_recoveries.fetch_add(1, Ordering::Relaxed);
    }

    pub fn snapshot(&self) -> BridgeResilienceSnapshot {
        BridgeResilienceSnapshot {
            upstream_retries: self.upstream_retries.load(Ordering::Relaxed),
            loopback_refused: self.loopback_refused.load(Ordering::Relaxed),
            tool_id_rewrites: self.tool_id_rewrites.load(Ordering::Relaxed),
            reasoning_recoveries: self.reasoning_recoveries.load(Ordering::Relaxed),
        }
    }
}

/// Build an HTTP client tuned for low-latency SSE streaming and persistent connection pooling.
///
/// Note: intentionally avoids a total request timeout so long reasoning/coding streams do not abort mid-flight.
pub fn build_bridge_http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .tcp_nodelay(true)
        .tcp_keepalive(Some(Duration::from_secs(30)))
        .pool_max_idle_per_host(16)
        .pool_idle_timeout(Some(Duration::from_secs(90)))
        .connect_timeout(Duration::from_secs(10))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpstreamErrorInfo {
    pub code: &'static str,
    pub message: String,
    pub is_loopback_refused: bool,
}

pub fn is_loopback_host(host: &str) -> bool {
    let trimmed = host
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_ascii_lowercase();
    if trimmed == "localhost" || trimmed == "::1" || trimmed == "0.0.0.0" {
        return true;
    }
    if let Some(v4) = trimmed.strip_prefix("::ffff:") {
        return is_loopback_host(v4);
    }
    let mut parts = trimmed.split('.');
    match (parts.next(), parts.next(), parts.next(), parts.next(), parts.next()) {
        (Some("127"), Some(b), Some(c), Some(d), None) => {
            b.parse::<u8>().is_ok() && c.parse::<u8>().is_ok() && d.parse::<u8>().is_ok()
        }
        _ => false,
    }
}

pub fn parse_host_port_from_url(url: &str) -> Option<(String, Option<u16>)> {
    let rest = url
        .split_once("://")
        .map(|(_, r)| r)
        .unwrap_or(url);
    let authority = rest.split(['/', '?', '#']).next()?.trim();
    if authority.is_empty() {
        return None;
    }
    let host_port = authority.rsplit_once('@').map(|(_, hp)| hp).unwrap_or(authority);
    if let Some(after_bracket) = host_port.strip_prefix('[') {
        let end = after_bracket.find(']')?;
        let host = after_bracket[..end].to_string();
        let port = after_bracket[end + 1..]
            .strip_prefix(':')
            .and_then(|p| p.parse::<u16>().ok());
        return Some((host, port));
    }
    if let Some((h, p)) = host_port.rsplit_once(':') {
        if let Ok(port) = p.parse::<u16>() {
            return Some((h.to_string(), Some(port)));
        }
    }
    Some((host_port.to_string(), None))
}

fn error_mentions_connection_refused(err: &dyn StdError) -> bool {
    let mut current: Option<&dyn StdError> = Some(err);
    while let Some(e) = current {
        let lower = e.to_string().to_ascii_lowercase();
        if lower.contains("connection refused")
            || lower.contains("econnrefused")
            || lower.contains("os error 61")
            || lower.contains("os error 111")
        {
            return true;
        }
        current = e.source();
    }
    false
}

/// Classify a transport error from reqwest, distinguishing a stopped local engine/proxy from remote outages.
pub fn describe_upstream_error(url: &str, err: &reqwest::Error) -> UpstreamErrorInfo {
    let endpoint = parse_host_port_from_url(url);
    let is_loopback = endpoint
        .as_ref()
        .is_some_and(|(host, _)| is_loopback_host(host));
    let refused = err.is_connect() && error_mentions_connection_refused(err);

    if is_loopback && refused {
        let target = match endpoint {
            Some((h, Some(p))) => format!("{h}:{p}"),
            Some((h, None)) => h,
            None => url.to_string(),
        };
        return UpstreamErrorInfo {
            code: UPSTREAM_LOOPBACK_REFUSED_CODE,
            is_loopback_refused: true,
            message: format!(
                "Upstream unreachable: connect ECONNREFUSED {target} — nothing is listening on that local port, \
                 so your local LLM server (Ollama/Magpie/LM Studio) or local proxy is not running. \
                 This is not a remote provider outage; start the local service and retry."
            ),
        };
    }

    if err.is_timeout() {
        return UpstreamErrorInfo {
            code: UPSTREAM_CONNECT_TIMEOUT_CODE,
            is_loopback_refused: false,
            message: format!("Upstream connection timed out reaching {url}: {err}"),
        };
    }

    UpstreamErrorInfo {
        code: UPSTREAM_UNREACHABLE_CODE,
        is_loopback_refused: false,
        message: format!("Upstream unreachable: {err}"),
    }
}

pub fn is_retryable_status(status: reqwest::StatusCode) -> bool {
    matches!(status.as_u16(), 429 | 502 | 503 | 504)
}

fn is_valid_reasoning_id(s: &str) -> bool {
    let lower = s.to_ascii_lowercase();
    lower.starts_with("rs_")
        && s.len() > 3
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn extract_missing_reasoning_id(error_text: &str) -> Option<String> {
    let lower = error_text.to_ascii_lowercase();
    let idx = lower.find("item with id 'rs_")?;
    let start = idx + "item with id '".len();
    let rest = &error_text[start..];
    let end = rest.find('\'')?;
    let id = &rest[..end];
    if !is_valid_reasoning_id(id) {
        return None;
    }
    let after = &lower[start + end + 1..];
    if after.contains("not found") && lower.contains("store") {
        return Some(id.to_string());
    }
    None
}

fn extract_unverifiable_reasoning_id(error_text: &str) -> Option<String> {
    let val: Value = serde_json::from_str(error_text).ok()?;
    let err = val.get("error")?;
    if err.get("code").and_then(Value::as_str) != Some("invalid_encrypted_content") {
        return None;
    }
    let msg = err.get("message").and_then(Value::as_str)?;
    let lower = msg.to_ascii_lowercase();
    let needle = "encrypted content for item ";
    let idx = lower.find(needle)?;
    let rest = &msg[idx + needle.len()..];
    let token = rest.split_whitespace().next()?;
    let trimmed = token.trim_end_matches([',', '.', ';']);
    if is_valid_reasoning_id(trimmed) && lower.contains("could not be verified") {
        Some(trimmed.to_string())
    } else {
        None
    }
}

fn has_ciphertext(item: &Value) -> bool {
    item.get("encrypted_content")
        .and_then(Value::as_str)
        .is_some_and(|s| !s.is_empty())
}

/// Strip stale or unverifiable `rs_*` reasoning items when replaying stateless (`store: false`) Responses requests.
pub fn strip_missing_or_unverifiable_reasoning_items(
    body: &Value,
    status: u16,
    error_text: &str,
) -> Option<Value> {
    let obj = body.as_object()?;
    if obj.get("store").and_then(Value::as_bool) != Some(false) {
        return None;
    }
    let input = obj.get("input")?.as_array()?;
    let is_full_replay =
        obj.get("previous_response_id").is_none_or(Value::is_null)
            && obj.get("conversation").is_none_or(Value::is_null);

    let filtered: Vec<Value> = if status == 404 {
        let missing_id = extract_missing_reasoning_id(error_text)?;
        let is_unsealed = |item: &Value| {
            matches!(
                item.get("type").and_then(Value::as_str),
                Some("reasoning" | "item_reference")
            ) && !has_ciphertext(item)
        };
        if !input.iter().any(|item| {
            item.get("id").and_then(Value::as_str) == Some(missing_id.as_str()) && is_unsealed(item)
        }) {
            return None;
        }
        let mut drop_ids: HashSet<String> = HashSet::from([missing_id]);
        if is_full_replay {
            for item in input {
                if item.get("type").and_then(Value::as_str) == Some("reasoning") && is_unsealed(item) {
                    if let Some(id) = item.get("id").and_then(Value::as_str) {
                        if is_valid_reasoning_id(id) {
                            drop_ids.insert(id.to_string());
                        }
                    }
                }
            }
        }
        input
            .iter()
            .filter(|item| {
                let id_match = item
                    .get("id")
                    .and_then(Value::as_str)
                    .is_some_and(|id| drop_ids.contains(id));
                !(id_match && is_unsealed(item))
            })
            .cloned()
            .collect()
    } else if status == 400 {
        let bad_id = extract_unverifiable_reasoning_id(error_text)?;
        let is_sealed = |item: &Value| {
            item.get("type").and_then(Value::as_str) == Some("reasoning") && has_ciphertext(item)
        };
        if !input.iter().any(|item| {
            item.get("id").and_then(Value::as_str) == Some(bad_id.as_str()) && is_sealed(item)
        }) {
            return None;
        }
        if !is_full_replay {
            input
                .iter()
                .filter(|item| {
                    !(item.get("id").and_then(Value::as_str) == Some(bad_id.as_str())
                        && is_sealed(item))
                })
                .cloned()
                .collect()
        } else {
            let mut drop_ids = HashSet::new();
            for item in input {
                if is_sealed(item) {
                    if let Some(id) = item.get("id").and_then(Value::as_str) {
                        if is_valid_reasoning_id(id) {
                            drop_ids.insert(id.to_string());
                        }
                    }
                }
            }
            input
                .iter()
                .filter(|item| {
                    let id_match = item
                        .get("id")
                        .and_then(Value::as_str)
                        .is_some_and(|id| drop_ids.contains(id));
                    let kind_match = is_sealed(item)
                        || item.get("type").and_then(Value::as_str) == Some("item_reference");
                    !(id_match && kind_match)
                })
                .cloned()
                .collect()
        }
    } else {
        return None;
    };

    if filtered.len() == input.len() {
        return None;
    }

    let mut next_obj = obj.clone();
    next_obj.insert("input".to_string(), Value::Array(filtered));
    Some(Value::Object(next_obj))
}

/// Deduplicates streamed Anthropic `tool_use` IDs against prior conversation history so clients never collide.
#[derive(Debug, Default, Clone)]
pub struct ToolUseIdDeduplicator {
    used_ids: HashSet<String>,
    rename_count: u64,
}

impl ToolUseIdDeduplicator {
    pub fn from_anthropic_request(payload: &Value) -> Self {
        let mut used_ids = HashSet::new();
        if let Some(messages) = payload.get("messages").and_then(Value::as_array) {
            for msg in messages {
                if let Some(content) = msg.get("content").and_then(Value::as_array) {
                    for block in content {
                        if block.get("type").and_then(Value::as_str) == Some("tool_use") {
                            if let Some(id) = block.get("id").and_then(Value::as_str) {
                                if !id.is_empty() {
                                    used_ids.insert(id.to_string());
                                }
                            }
                        }
                    }
                }
            }
        }
        Self {
            used_ids,
            rename_count: 0,
        }
    }

    pub fn has_history_ids(&self) -> bool {
        !self.used_ids.is_empty()
    }

    pub fn rename_count(&self) -> u64 {
        self.rename_count
    }

    pub fn resolve(&mut self, id: &str) -> (String, bool) {
        if self.used_ids.insert(id.to_string()) {
            return (id.to_string(), false);
        }
        let mut k = 2usize;
        loop {
            let candidate = format!("{id}_dup{k}");
            if self.used_ids.insert(candidate.clone()) {
                self.rename_count += 1;
                return (candidate, true);
            }
            k += 1;
        }
    }

    pub fn rewrite_anthropic_event(&mut self, event_name: &str, data: &mut Value) -> bool {
        if event_name != "content_block_start" {
            return false;
        }
        let Some(block) = data.get_mut("content_block").and_then(Value::as_object_mut) else {
            return false;
        };
        if block.get("type").and_then(Value::as_str) != Some("tool_use") {
            return false;
        }
        let Some(id) = block.get("id").and_then(Value::as_str).map(str::to_string) else {
            return false;
        };
        if id.is_empty() {
            return false;
        }
        let (resolved, changed) = self.resolve(&id);
        if changed {
            block.insert("id".to_string(), Value::String(resolved));
        }
        changed
    }
}

fn header_str(headers: &HeaderMap, name: &str) -> Option<String> {
    headers
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn apply_auth_headers(
    src: &HeaderMap,
    mut req: reqwest::RequestBuilder,
    forward_bridge_token: bool,
) -> reqwest::RequestBuilder {
    if forward_bridge_token {
        if let Some(auth) = header_str(src, "authorization") {
            req = req.header("authorization", auth);
        }
        if let Some(xkey) = header_str(src, "x-api-key") {
            req = req.header("x-api-key", xkey);
        }
    } else if let Some(auth) = header_str(src, "authorization") {
        if auth != "Bearer mateone-local-bridge" {
            req = req.header("authorization", auth);
        }
    }
    req
}

const RETRY_DELAYS_MS: [u64; 2] = [250, 600];

/// Execute an upstream JSON POST with transient backoff, loopback fast-fail, and optional Responses reasoning recovery.
pub async fn send_upstream_with_retry(
    http: &reqwest::Client,
    url: &str,
    headers: &HeaderMap,
    payload: &Value,
    forward_bridge_token: bool,
    allow_reasoning_recovery: bool,
    metrics: &BridgeResilienceMetrics,
) -> Result<reqwest::Response, (StatusCode, Value)> {
    let mut current_payload = payload.clone();
    let mut recovery_used = false;
    let mut retry_idx = 0usize;

    loop {
        let req_builder = apply_auth_headers(
            headers,
            http.post(url).json(&current_payload),
            forward_bridge_token,
        );

        match req_builder.send().await {
            Ok(resp) => {
                let status = resp.status();
                if is_retryable_status(status) && retry_idx < RETRY_DELAYS_MS.len() {
                    metrics.inc_upstream_retry();
                    let delay = RETRY_DELAYS_MS[retry_idx];
                    retry_idx += 1;
                    tokio::time::sleep(Duration::from_millis(delay)).await;
                    continue;
                }

                if allow_reasoning_recovery
                    && !recovery_used
                    && matches!(status.as_u16(), 400 | 404)
                {
                    let raw_status =
                        StatusCode::from_u16(status.as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
                    let text = resp.text().await.unwrap_or_default();
                    if let Some(cleaned) = strip_missing_or_unverifiable_reasoning_items(
                        &current_payload,
                        raw_status.as_u16(),
                        &text,
                    ) {
                        metrics.inc_reasoning_recovery();
                        current_payload = cleaned;
                        recovery_used = true;
                        continue;
                    }
                    let err_json = serde_json::from_str::<Value>(&text)
                        .unwrap_or_else(|_| json!({ "error": text }));
                    return Err((raw_status, err_json));
                }

                return Ok(resp);
            }
            Err(err) => {
                let info = describe_upstream_error(url, &err);
                if info.is_loopback_refused {
                    metrics.inc_loopback_refused();
                    return Err((
                        StatusCode::BAD_GATEWAY,
                        json!({
                            "code": info.code,
                            "error": info.message,
                        }),
                    ));
                }

                if (err.is_connect() || err.is_timeout()) && retry_idx < RETRY_DELAYS_MS.len() {
                    metrics.inc_upstream_retry();
                    let delay = RETRY_DELAYS_MS[retry_idx];
                    retry_idx += 1;
                    tokio::time::sleep(Duration::from_millis(delay)).await;
                    continue;
                }

                return Err((
                    StatusCode::BAD_GATEWAY,
                    json!({
                        "code": info.code,
                        "error": info.message,
                    }),
                ));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::routing::post;
    use axum::{Json, Router};
    use std::sync::atomic::AtomicUsize;
    use std::sync::Arc;
    use tokio::net::TcpListener;

    #[test]
    fn recognizes_loopback_hosts() {
        assert!(is_loopback_host("localhost"));
        assert!(is_loopback_host("127.0.0.1"));
        assert!(is_loopback_host("127.0.0.42"));
        assert!(is_loopback_host("::1"));
        assert!(is_loopback_host("[::1]"));
        assert!(is_loopback_host("::ffff:127.0.0.1"));
        assert!(!is_loopback_host("api.openai.com"));
        assert!(!is_loopback_host("10.0.0.1"));
    }

    #[test]
    fn parses_host_and_port_from_urls() {
        assert_eq!(
            parse_host_port_from_url("http://127.0.0.1:11434/v1/chat/completions"),
            Some(("127.0.0.1".to_string(), Some(11434)))
        );
        assert_eq!(
            parse_host_port_from_url("http://[::1]:8081/v1/messages"),
            Some(("::1".to_string(), Some(8081)))
        );
        assert_eq!(
            parse_host_port_from_url("https://api.deepseek.com/v1"),
            Some(("api.deepseek.com".to_string(), None))
        );
    }

    #[test]
    fn strips_missing_unsealed_reasoning_items_on_404() {
        let body = json!({
            "model": "gpt-5",
            "store": false,
            "input": [
                { "type": "reasoning", "id": "rs_missing_1" },
                { "type": "item_reference", "id": "rs_missing_1" },
                { "type": "reasoning", "id": "rs_other_unsealed" },
                { "type": "message", "role": "user", "content": "hi" }
            ]
        });
        let err = "Item with id 'rs_missing_1' not found. Items are not persisted when `store` is set to false.";
        let cleaned = strip_missing_or_unverifiable_reasoning_items(&body, 404, err)
            .expect("should clean missing reasoning items");
        let arr = cleaned["input"].as_array().expect("input array");
        assert_eq!(arr.len(), 1);
        assert_eq!(arr[0]["type"], "message");
    }

    #[test]
    fn strips_unverifiable_sealed_reasoning_items_on_400() {
        let body = json!({
            "model": "gpt-5",
            "store": false,
            "input": [
                { "type": "reasoning", "id": "rs_enc_1", "encrypted_content": "ciphertext" },
                { "type": "item_reference", "id": "rs_enc_1" },
                { "type": "message", "role": "user", "content": "hello" }
            ]
        });
        let err = json!({
            "error": {
                "code": "invalid_encrypted_content",
                "message": "Encrypted content for item rs_enc_1 could not be verified. Reason: encrypted content could not be decrypted or parsed."
            }
        })
        .to_string();
        let cleaned = strip_missing_or_unverifiable_reasoning_items(&body, 400, &err)
            .expect("should clean unverifiable sealed reasoning");
        let arr = cleaned["input"].as_array().expect("input array");
        assert_eq!(arr.len(), 1);
        assert_eq!(arr[0]["role"], "user");
    }

    #[test]
    fn deduplicates_colliding_tool_use_ids_in_stream_events() {
        let req = json!({
            "messages": [
                {
                    "role": "assistant",
                    "content": [
                        { "type": "tool_use", "id": "tool_1", "name": "read", "input": {} },
                        { "type": "tool_use", "id": "tool_1_dup2", "name": "read", "input": {} }
                    ]
                }
            ]
        });
        let mut dedup = ToolUseIdDeduplicator::from_anthropic_request(&req);
        assert!(dedup.has_history_ids());

        let mut ev1 = json!({
            "type": "content_block_start",
            "index": 0,
            "content_block": { "type": "tool_use", "id": "tool_1", "name": "bash", "input": {} }
        });
        assert!(dedup.rewrite_anthropic_event("content_block_start", &mut ev1));
        assert_eq!(ev1["content_block"]["id"], "tool_1_dup3");

        let mut ev2 = json!({
            "type": "content_block_start",
            "index": 1,
            "content_block": { "type": "tool_use", "id": "tool_fresh", "name": "read", "input": {} }
        });
        assert!(!dedup.rewrite_anthropic_event("content_block_start", &mut ev2));
        assert_eq!(ev2["content_block"]["id"], "tool_fresh");
        assert_eq!(dedup.rename_count(), 1);
    }

    #[tokio::test]
    async fn send_upstream_fast_fails_loopback_econnrefused() {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let port = listener.local_addr().expect("addr").port();
        drop(listener);

        let url = format!("http://127.0.0.1:{port}/v1/chat/completions");
        let http = build_bridge_http_client();
        let metrics = BridgeResilienceMetrics::default();
        let err = send_upstream_with_retry(
            &http,
            &url,
            &HeaderMap::new(),
            &json!({ "model": "test", "messages": [] }),
            true,
            false,
            &metrics,
        )
        .await
        .expect_err("closed loopback port should fail immediately");

        assert_eq!(err.0, StatusCode::BAD_GATEWAY);
        assert_eq!(err.1["code"], UPSTREAM_LOOPBACK_REFUSED_CODE);
        let snap = metrics.snapshot();
        assert_eq!(snap.loopback_refused, 1);
        assert_eq!(snap.upstream_retries, 0);
    }

    #[tokio::test]
    async fn send_upstream_retries_503_then_recovers() {
        let attempts = Arc::new(AtomicUsize::new(0));
        let attempts_handler = attempts.clone();
        let app = Router::new().route(
            "/v1/chat/completions",
            post(move || {
                let n = attempts_handler.clone();
                async move {
                    if n.fetch_add(1, Ordering::SeqCst) == 0 {
                        (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "error": "busy" })))
                    } else {
                        (StatusCode::OK, Json(json!({ "ok": true })))
                    }
                }
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let addr = listener.local_addr().expect("addr");
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        let url = format!("http://{addr}/v1/chat/completions");
        let http = build_bridge_http_client();
        let metrics = BridgeResilienceMetrics::default();
        let resp = send_upstream_with_retry(
            &http,
            &url,
            &HeaderMap::new(),
            &json!({ "model": "test" }),
            true,
            false,
            &metrics,
        )
        .await
        .expect("should recover on second attempt");

        assert_eq!(resp.status(), StatusCode::OK);
        let snap = metrics.snapshot();
        assert_eq!(snap.upstream_retries, 1);
        assert_eq!(snap.loopback_refused, 0);
    }
}
