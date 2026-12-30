//! Async MCP bridge exposing MateOne Android ADB automation (7 tools).

use std::time::Duration;

use mateone_core::http_security::configured_local_token;
use reqwest::Method;
use serde_json::{json, Value};

use crate::jsonrpc::{McpToolCallResult, McpToolDefinition};

const ANDROID_SERVER_ID: &str = "mateone-android";

pub const ANDROID_MCP_TOOL_NAMES: &[&str] = &[
    "android_status",
    "android_list_devices",
    "android_get_state",
    "android_tap",
    "android_swipe",
    "android_type_text",
    "android_keyevent",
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

pub struct AndroidMcpBridge {
    runtime_base_url: String,
    http: reqwest::Client,
}

impl Default for AndroidMcpBridge {
    fn default() -> Self {
        Self::new()
    }
}

impl AndroidMcpBridge {
    pub fn new() -> Self {
        Self::with_base_url(default_runtime_base_url())
    }

    pub fn with_base_url(base_url: impl Into<String>) -> Self {
        let runtime_base_url = base_url.into().trim().trim_end_matches('/').to_string();
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(25))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            runtime_base_url,
            http,
        }
    }

    pub fn handles_tool(name: &str) -> bool {
        ANDROID_MCP_TOOL_NAMES.contains(&name)
    }

    pub fn list_tools(&self) -> Vec<McpToolDefinition> {
        let sid = Some(ANDROID_SERVER_ID.to_string());
        let tool = |name: &str, desc: &str, schema: Value| McpToolDefinition {
            name: name.to_string(),
            description: desc.to_string(),
            input_schema: schema,
            server_id: sid.clone(),
        };
        vec![
            tool("android_status", "Get Android ADB opt-in status, detected adb path, and connected devices.", json!({"type":"object","properties":{}})),
            tool("android_list_devices", "List connected Android devices reported by adb devices -l.", json!({"type":"object","properties":{}})),
            tool("android_get_state", "Capture an Android device screenshot via adb exec-out screencap.", json!({"type":"object","properties":{"serial":{"type":"string"}}})),
            tool("android_tap", "Tap screen coordinates (x, y) on an Android device.", json!({"type":"object","properties":{"serial":{"type":"string"},"x":{"type":"integer"},"y":{"type":"integer"}},"required":["x","y"]})),
            tool("android_swipe", "Swipe between two points on an Android device.", json!({"type":"object","properties":{"serial":{"type":"string"},"x1":{"type":"integer"},"y1":{"type":"integer"},"x2":{"type":"integer"},"y2":{"type":"integer"},"durationMs":{"type":"integer"}},"required":["x1","y1","x2","y2"]})),
            tool("android_type_text", "Type printable ASCII text on an Android device via adb input text.", json!({"type":"object","properties":{"serial":{"type":"string"},"text":{"type":"string"}},"required":["text"]})),
            tool("android_keyevent", "Send a validated Android KEYCODE_* event.", json!({"type":"object","properties":{"serial":{"type":"string"},"key":{"type":"string"}},"required":["key"]})),
        ]
    }

    pub async fn call_tool(&self, name: &str, args: Value) -> Option<McpToolCallResult> {
        if !Self::handles_tool(name) {
            return None;
        }
        let res = if name == "android_status" {
            let url = format!("{}/api/local/android-use/status", self.runtime_base_url);
            let mut req = self.http.request(Method::GET, &url);
            if let Some(tok) = configured_local_token() {
                req = req.header("x-mateone-token", tok);
            }
            req.send().await
        } else {
            let action = name.strip_prefix("android_").unwrap_or(name);
            let url = format!("{}/api/local/android-use/actions", self.runtime_base_url);
            let mut req = self.http.request(Method::POST, &url).json(&json!({
                "action": action,
                "payload": args,
            }));
            if let Some(tok) = configured_local_token() {
                req = req.header("x-mateone-token", tok);
            }
            req.send().await
        };

        Some(match res {
            Ok(resp) => {
                let status = resp.status();
                let val: Value = resp
                    .json()
                    .await
                    .unwrap_or_else(|_| json!({ "ok": false, "error": format!("HTTP {status}") }));
                if status.is_success() {
                    McpToolCallResult::with_json_summary(name, val)
                } else {
                    let msg = val
                        .get("error")
                        .or_else(|| val.get("message"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("Android ADB request failed");
                    McpToolCallResult::error(msg)
                }
            }
            Err(err) => McpToolCallResult::error(format!("Failed to reach MateOne runtime: {err}")),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exposes_all_seven_android_tools() {
        let bridge = AndroidMcpBridge::with_base_url("http://127.0.0.1:8082");
        let tools = bridge.list_tools();
        assert_eq!(tools.len(), 7);
        for name in ANDROID_MCP_TOOL_NAMES {
            assert!(AndroidMcpBridge::handles_tool(name));
            assert!(tools.iter().any(|t| t.name == *name));
        }
    }
}
