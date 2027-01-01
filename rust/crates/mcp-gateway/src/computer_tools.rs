//! Async MCP bridge exposing MateOne Computer Use desktop automation (18 tools).

use std::time::Duration;

use mateone_core::http_security::configured_local_token;
use reqwest::Method;
use serde_json::{json, Value};

use crate::jsonrpc::{McpToolCallResult, McpToolDefinition};

const COMPUTER_SERVER_ID: &str = "mateone-computer";

pub const COMPUTER_MCP_TOOL_NAMES: &[&str] = &[
    "computer_status",
    "computer_check_permissions",
    "computer_list_apps",
    "computer_list_windows",
    "computer_launch_app",
    "computer_get_desktop_state",
    "computer_get_window_state",
    "computer_click",
    "computer_double_click",
    "computer_right_click",
    "computer_drag",
    "computer_type_text",
    "computer_press_key",
    "computer_hotkey",
    "computer_scroll",
    "computer_bring_to_front",
    "computer_set_window_frame",
    "computer_run_steps",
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

pub struct ComputerMcpBridge {
    runtime_base_url: String,
    http: reqwest::Client,
}

impl Default for ComputerMcpBridge {
    fn default() -> Self {
        Self::new()
    }
}

impl ComputerMcpBridge {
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
        COMPUTER_MCP_TOOL_NAMES.contains(&name)
    }

    pub fn list_tools(&self) -> Vec<McpToolDefinition> {
        let sid = Some(COMPUTER_SERVER_ID.to_string());
        let tool = |name: &str, desc: &str, schema: Value| McpToolDefinition {
            name: name.to_string(),
            description: desc.to_string(),
            input_schema: schema,
            server_id: sid.clone(),
        };
        vec![
            tool("computer_status", "Check Computer Use opt-in state, pause switch, and OS permission status.", json!({"type":"object","properties":{}})),
            tool("computer_check_permissions", "Probe OS Accessibility and Screen Recording permissions without modal prompts.", json!({"type":"object","properties":{}})),
            tool("computer_list_apps", "List running foreground desktop applications with pid, name, and bundleId.", json!({"type":"object","properties":{}})),
            tool("computer_list_windows", "List visible top-level windows filtered by optional pid or query.", json!({"type":"object","properties":{"pid":{"type":"integer"},"query":{"type":"string"},"processName":{"type":"string"}}})),
            tool("computer_launch_app", "Launch a desktop application visibly by name (e.g. 'Calculator', 'Google Chrome', 'Notes', 'calc', 'notepad') or macOS bundleId.", json!({"type":"object","properties":{"name":{"type":"string"},"bundleId":{"type":"string"}}})),
            tool("computer_get_desktop_state", "Capture the primary display screenshot and return a fresh captureId (valid 120s).", json!({"type":"object","properties":{}})),
            tool("computer_get_window_state", "Inspect AX UI elements of a window, returning snapshotId and element tokens.", json!({"type":"object","properties":{"pid":{"type":"integer"},"windowId":{"type":"integer"},"maxElements":{"type":"integer"},"includeScreenshot":{"type":"boolean"}},"required":["pid"]})),
            tool("computer_click", "Left-click window coordinates/element token or authorized desktop capture.", json!({"type":"object","properties":{"pid":{"type":"integer"},"windowId":{"type":"integer"},"x":{"type":"number"},"y":{"type":"number"},"elementToken":{"type":"string"},"captureId":{"type":"string"},"target":{"type":"object"}}})),
            tool("computer_double_click", "Double-click window coordinates or element token.", json!({"type":"object","properties":{"pid":{"type":"integer"},"windowId":{"type":"integer"},"x":{"type":"number"},"y":{"type":"number"},"elementToken":{"type":"string"}}})),
            tool("computer_right_click", "Right-click window coordinates or element token.", json!({"type":"object","properties":{"pid":{"type":"integer"},"windowId":{"type":"integer"},"x":{"type":"number"},"y":{"type":"number"},"elementToken":{"type":"string"}}})),
            tool("computer_drag", "Drag between two coordinates inside a window or authorized desktop.", json!({"type":"object","properties":{"pid":{"type":"integer"},"x":{"type":"number"},"y":{"type":"number"},"toX":{"type":"number"},"toY":{"type":"number"},"captureId":{"type":"string"},"target":{"type":"object"}},"required":["x","y","toX","toY"]})),
            tool("computer_type_text", "Type text into the target app (refuses secure password fields).", json!({"type":"object","properties":{"pid":{"type":"integer"},"windowId":{"type":"integer"},"text":{"type":"string"},"elementToken":{"type":"string"}},"required":["pid","text"]})),
            tool("computer_press_key", "Press a single named key in the target app.", json!({"type":"object","properties":{"pid":{"type":"integer"},"key":{"type":"string"}},"required":["pid","key"]})),
            tool("computer_hotkey", "Press a keyboard chord (blocks lock/logout/sleep/force-quit shortcuts). Accepts keys as [\"cmd\",\"k\"] or \"cmd+k\", shortcut, or modifiers + key.", json!({"type":"object","properties":{"pid":{"type":"integer"},"keys":{"oneOf":[{"type":"array","items":{"type":"string"}},{"type":"string"}]},"shortcut":{"type":"string"},"modifiers":{"type":"array","items":{"type":"string"}},"key":{"type":"string"}},"required":["pid"]})),
            tool("computer_scroll", "Scroll vertically in the target app.", json!({"type":"object","properties":{"pid":{"type":"integer"},"deltaY":{"type":"integer"}},"required":["pid"]})),
            tool("computer_bring_to_front", "Bring a non-host application window to the foreground.", json!({"type":"object","properties":{"pid":{"type":"integer"}},"required":["pid"]})),
            tool("computer_set_window_frame", "Move or resize an application window frame.", json!({"type":"object","properties":{"pid":{"type":"integer"},"x":{"type":"integer"},"y":{"type":"integer"},"width":{"type":"integer"},"height":{"type":"integer"}},"required":["pid","x","y","width","height"]})),
            tool("computer_run_steps", "Execute 1 to 16 sequential window-scoped Computer Use actions with per-step safety guards. Each step uses {tool, args} (also accepts action, arguments, inline fields, and optional computer_ prefix).", json!({"type":"object","properties":{"pid":{"type":"integer"},"windowId":{"type":"integer"},"steps":{"type":"array","items":{"type":"object","properties":{"tool":{"type":"string"},"args":{"type":"object"}},"required":["tool"]}},"delayMs":{"type":"integer"}},"required":["steps"]})),
        ]
    }

    pub async fn call_tool(&self, name: &str, args: Value) -> Option<McpToolCallResult> {
        if !Self::handles_tool(name) {
            return None;
        }
        let res = if name == "computer_status" {
            let url = format!("{}/api/local/computer-use/status", self.runtime_base_url);
            let mut req = self.http.request(Method::GET, &url);
            if let Some(tok) = configured_local_token() {
                req = req.header("x-mateone-token", tok);
            }
            req.send().await
        } else {
            let action = name.strip_prefix("computer_").unwrap_or(name);
            let url = format!("{}/api/local/computer-use/actions", self.runtime_base_url);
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
                        .unwrap_or("Computer Use request failed");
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
    fn exposes_all_eighteen_computer_use_tools() {
        let bridge = ComputerMcpBridge::with_base_url("http://127.0.0.1:8082");
        let tools = bridge.list_tools();
        assert_eq!(tools.len(), 18);
        for name in COMPUTER_MCP_TOOL_NAMES {
            assert!(ComputerMcpBridge::handles_tool(name));
            assert!(tools.iter().any(|t| t.name == *name));
        }
    }
}
