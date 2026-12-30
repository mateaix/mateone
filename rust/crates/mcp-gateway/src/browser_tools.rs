//! Async bridge exposing MateOne Chrome/Edge browser automation as standard MCP tools.

use std::time::Duration;

use mateone_core::http_security::configured_local_token;
use reqwest::Method;
use serde_json::{json, Value};

use crate::jsonrpc::{McpToolCallResult, McpToolDefinition};

const BROWSER_SERVER_ID: &str = "mateone-browser";

pub const BROWSER_MCP_TOOL_NAMES: &[&str] = &[
    "browser_status",
    "browser_start",
    "browser_stop",
    "browser_tabs",
    "browser_open",
    "browser_navigate",
    "browser_snapshot",
    "browser_read",
    "browser_batch",
    "browser_act",
    "browser_extract",
    "browser_screenshot",
    "browser_pdf",
    "browser_evaluate",
    "browser_upload",
    "browser_console",
    "browser_requests",
    "browser_dialog",
];

fn default_runtime_base_url() -> String {
    if let Ok(explicit) = std::env::var("MATEONE_RUNTIME_URL") {
        let trimmed = explicit.trim().trim_end_matches('/');
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    let port = std::env::var("MATEONE_RUNTIME_PORT")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "8082".to_string());
    format!("http://127.0.0.1:{port}")
}

pub struct BrowserMcpBridge {
    runtime_base_url: String,
    http: reqwest::Client,
}

impl Default for BrowserMcpBridge {
    fn default() -> Self {
        Self::new()
    }
}

impl BrowserMcpBridge {
    pub fn new() -> Self {
        Self::with_base_url(default_runtime_base_url())
    }

    pub fn with_base_url(base_url: impl Into<String>) -> Self {
        let runtime_base_url = base_url.into().trim().trim_end_matches('/').to_string();
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            runtime_base_url,
            http,
        }
    }

    pub fn handles_tool(name: &str) -> bool {
        BROWSER_MCP_TOOL_NAMES.contains(&name)
    }

    pub fn list_tools(&self) -> Vec<McpToolDefinition> {
        let sid = Some(BROWSER_SERVER_ID.to_string());
        vec![
            McpToolDefinition {
                name: "browser_status".to_string(),
                description: "Get MateOne browser automation target, paired Chrome/Edge extension status, and active tab counts.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {}
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_tabs".to_string(),
                description: "List open tabs in the connected Chrome/Edge browser, distinguishing owner='mateone' vs owner='user' tabs.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "clientId": { "type": "string" }
                    }
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_open".to_string(),
                description: "Open an http/https URL (e.g. 'https://www.baidu.com') in the user's configured browser or MateOne's isolated Chrome window.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "url": { "type": "string" },
                        "clientId": { "type": "string" },
                        "background": { "type": "boolean" }
                    },
                    "required": ["url"]
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_navigate".to_string(),
                description: "Navigate a MateOne-owned tab to a new allowlisted http/https URL.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "tabId": { "type": "integer" },
                        "url": { "type": "string" },
                        "clientId": { "type": "string" }
                    },
                    "required": ["url"]
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_snapshot".to_string(),
                description: "Capture a compact DOM/interactive-element snapshot (with eN refs across open Shadow DOM and same-origin iframes).".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "tabId": { "type": "integer" },
                        "maxChars": { "type": "integer" },
                        "clientId": { "type": "string" }
                    }
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_act".to_string(),
                description: "Execute a page interaction or condition wait (click, clickCoords, drag, resize, type, press, select, hover, scroll, wait, focus, close).".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "tabId": { "type": "integer" },
                        "kind": { "type": "string", "enum": ["click", "clickCoords", "drag", "resize", "type", "press", "select", "hover", "scroll", "wait", "focus", "close"] },
                        "ref": { "type": "string" },
                        "selector": { "type": "string" },
                        "text": { "type": "string" },
                        "textGone": { "type": "string" },
                        "urlIncludes": { "type": "string" },
                        "loadState": { "type": "string", "enum": ["domcontentloaded", "complete"] },
                        "timeoutMs": { "type": "integer" },
                        "submit": { "type": "boolean" },
                        "key": { "type": "string" },
                        "value": { "type": "string" },
                        "values": { "type": "array", "items": { "type": "string" } },
                        "button": { "type": "string", "enum": ["left", "middle", "right"] },
                        "doubleClick": { "type": "boolean" },
                        "modifiers": { "type": "array", "items": { "type": "string" } },
                        "x": { "type": "number" },
                        "y": { "type": "number" },
                        "startRef": { "type": "string" },
                        "endRef": { "type": "string" },
                        "startSelector": { "type": "string" },
                        "endSelector": { "type": "string" },
                        "width": { "type": "integer" },
                        "height": { "type": "integer" },
                        "deltaY": { "type": "number" },
                        "waitMs": { "type": "integer" },
                        "snapshotId": { "type": "string" },
                        "clientId": { "type": "string" }
                    },
                    "required": ["kind"]
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_extract".to_string(),
                description: "Extract structured fields from the page using CSS selectors.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "tabId": { "type": "integer" },
                        "fields": { "type": "object" },
                        "multiple": { "type": "boolean" },
                        "selector": { "type": "string" },
                        "clientId": { "type": "string" }
                    },
                    "required": ["fields"]
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_screenshot".to_string(),
                description: "Capture a screenshot of the visible tab viewport (data URL PNG).".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "tabId": { "type": "integer" },
                        "clientId": { "type": "string" }
                    }
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_evaluate".to_string(),
                description: "Evaluate a JavaScript expression/function in the target tab and return its JSON-serializable result.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "tabId": { "type": "integer" },
                        "script": { "type": "string" },
                        "clientId": { "type": "string" }
                    },
                    "required": ["script"]
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_upload".to_string(),
                description: "Safely upload local files into an <input type=\"file\"> on a MateOne-owned tab (blocks sensitive credential paths, 20 MiB/file, 30 MiB/batch).".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "tabId": { "type": "integer" },
                        "paths": { "type": "array", "items": { "type": "string" } },
                        "ref": { "type": "string" },
                        "selector": { "type": "string" },
                        "clientId": { "type": "string" }
                    },
                    "required": ["paths"]
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_console".to_string(),
                description: "Read recent console logs captured on a MateOne-managed tab (up to 200 entries).".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "tabId": { "type": "integer" },
                        "level": { "type": "string", "enum": ["log", "info", "warn", "error"] },
                        "clear": { "type": "boolean" },
                        "clientId": { "type": "string" }
                    }
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_requests".to_string(),
                description: "Read recent fetch/XHR network requests captured on a MateOne-managed tab (URLs automatically redacted).".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "tabId": { "type": "integer" },
                        "filter": { "type": "string" },
                        "clear": { "type": "boolean" },
                        "clientId": { "type": "string" }
                    }
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_dialog".to_string(),
                description: "Arm automatic handling for native alert/confirm/prompt dialogs on a MateOne-owned tab and read handled events.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "tabId": { "type": "integer" },
                        "armed": { "type": "boolean" },
                        "accept": { "type": "boolean" },
                        "promptText": { "type": "string" },
                        "clear": { "type": "boolean" },
                        "clientId": { "type": "string" }
                    }
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_start".to_string(),
                description: "Start the isolated MateOne Chrome/Edge CDP browser (optionally headless).".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "headless": { "type": "boolean" },
                        "backend": { "type": "string", "enum": ["isolated", "my_browser"] }
                    }
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_stop".to_string(),
                description: "Stop the isolated MateOne Chrome/Edge browser cleanly.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {}
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_read".to_string(),
                description: "Open and read clean text + login-wall status from 1 to 4 allowlisted http/https URLs.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "url": { "type": "string" },
                        "urls": { "type": "array", "items": { "type": "string" } },
                        "maxChars": { "type": "integer" },
                        "backend": { "type": "string", "enum": ["isolated", "my_browser"] }
                    }
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_batch".to_string(),
                description: "Execute 1 to 12 sequential browser steps in one call, stopping at the first error.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "steps": { "type": "array", "items": { "type": "object" } },
                        "tabId": {},
                        "backend": { "type": "string", "enum": ["isolated", "my_browser"] }
                    },
                    "required": ["steps"]
                }),
                server_id: sid.clone(),
            },
            McpToolDefinition {
                name: "browser_pdf".to_string(),
                description: "Export the active isolated browser tab as a PDF (base64 encoded).".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": {
                        "tabId": { "type": "string" }
                    }
                }),
                server_id: sid,
            },
        ]
    }

    async fn request_runtime(
        &self,
        method: Method,
        path: &str,
        body: Option<Value>,
    ) -> Result<Value, String> {
        let url = format!("{}{}", self.runtime_base_url, path);
        let mut req = self.http.request(method, &url);
        if let Some(tok) = configured_local_token() {
            req = req.header("x-mateone-token", tok);
        }
        if let Some(payload) = body {
            req = req.json(&payload);
        }
        let resp = req
            .send()
            .await
            .map_err(|e| format!("Failed to reach MateOne runtime at {url}: {e}"))?;
        let status = resp.status();
        let val: Value = resp
            .json()
            .await
            .unwrap_or_else(|_| json!({ "ok": false, "error": format!("HTTP {status}") }));
        if !status.is_success() {
            let msg = val
                .get("message")
                .or_else(|| val.get("error"))
                .and_then(|v| v.as_str())
                .unwrap_or("Browser extension request failed");
            return Err(msg.to_string());
        }
        Ok(val)
    }

    pub async fn call_tool(&self, name: &str, args: Value) -> Option<McpToolCallResult> {
        if !Self::handles_tool(name) {
            return None;
        }
        let client_id = args.get("clientId").and_then(|v| v.as_str()).map(str::to_string);
        let backend = args.get("backend").and_then(|v| v.as_str()).map(str::to_string);
        let res = if name == "browser_status" {
            self.request_runtime(Method::GET, "/api/local/browser-ext/status", None)
                .await
        } else {
            let action = name.strip_prefix("browser_").unwrap_or(name);
            let mut body = json!({
                "action": action,
                "payload": args,
            });
            if let Some(cid) = client_id {
                body["clientId"] = Value::String(cid);
            }
            if let Some(b) = backend {
                body["backend"] = Value::String(b);
            }
            self.request_runtime(Method::POST, "/api/local/browser-ext/actions", Some(body))
                .await
        };

        Some(match res {
            Ok(data) => McpToolCallResult::with_json_summary(name, data),
            Err(err) => McpToolCallResult::error(err),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exposes_all_eighteen_browser_mcp_tools() {
        let bridge = BrowserMcpBridge::with_base_url("http://127.0.0.1:8082");
        let tools = bridge.list_tools();
        assert_eq!(tools.len(), 18);
        for name in BROWSER_MCP_TOOL_NAMES {
            assert!(BrowserMcpBridge::handles_tool(name));
            assert!(tools.iter().any(|t| t.name == *name));
        }
        assert!(!BrowserMcpBridge::handles_tool("ssh_hosts_list"));
    }
}
