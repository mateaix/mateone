use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const PARSE_ERROR: i32 = -32700;
pub const INVALID_REQUEST: i32 = -32600;
pub const METHOD_NOT_FOUND: i32 = -32601;
pub const INVALID_PARAMS: i32 = -32602;
pub const INTERNAL_ERROR: i32 = -32603;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JsonRpcRequest {
    pub jsonrpc: String,
    #[serde(default)]
    pub id: Option<Value>,
    pub method: String,
    #[serde(default)]
    pub params: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct JsonRpcError {
    pub code: i32,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JsonRpcResponse {
    pub jsonrpc: String,
    pub id: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<JsonRpcError>,
}

impl JsonRpcResponse {
    pub fn ok(id: Value, result: Value) -> Self {
        Self {
            jsonrpc: "2.0".to_string(),
            id,
            result: Some(result),
            error: None,
        }
    }

    pub fn err(id: Value, code: i32, message: impl Into<String>) -> Self {
        Self {
            jsonrpc: "2.0".to_string(),
            id,
            result: None,
            error: Some(JsonRpcError {
                code,
                message: message.into(),
                data: None,
            }),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct McpToolDefinition {
    pub name: String,
    pub description: String,
    #[serde(rename = "inputSchema", alias = "input_schema")]
    pub input_schema: Value,
    #[serde(
        rename = "serverId",
        alias = "server_id",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub server_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct McpResourceDefinition {
    pub uri: String,
    pub name: String,
    pub mime_type: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct McpContentBlock {
    #[serde(rename = "type")]
    pub kind: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct McpToolCallResult {
    pub content: Vec<McpContentBlock>,
    #[serde(rename = "isError", alias = "is_error", default)]
    pub is_error: bool,
    #[serde(
        rename = "structuredContent",
        alias = "structured_content",
        skip_serializing_if = "Option::is_none"
    )]
    pub structured_content: Option<Value>,
}

impl McpToolCallResult {
    pub fn text(text: impl Into<String>, structured: Option<Value>) -> Self {
        Self {
            content: vec![McpContentBlock {
                kind: "text".to_string(),
                text: text.into(),
            }],
            is_error: false,
            structured_content: structured,
        }
    }

    pub fn with_json_summary(tool_name: &str, structured: Value) -> Self {
        let sanitized = sanitize_summary_value(&structured);
        let summary = match serde_json::to_string(&sanitized) {
            Ok(raw) => truncate_utf8(&raw, 12_000, "...(truncated)"),
            Err(_) => format!("Executed {tool_name}"),
        };
        Self::text(summary, Some(structured))
    }

    pub fn error(message: impl Into<String>) -> Self {
        Self {
            content: vec![McpContentBlock {
                kind: "text".to_string(),
                text: message.into(),
            }],
            is_error: true,
            structured_content: None,
        }
    }
}

const OMITTED_BASE64_KEYS: &[&str] = &[
    "dataBase64",
    "screenshotBase64",
    "imageBase64",
    "pngBase64",
    "base64",
];

fn truncate_utf8(s: &str, max_bytes: usize, suffix: &str) -> String {
    if s.len() <= max_bytes {
        return s.to_string();
    }
    let mut end = max_bytes;
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    let mut out = String::with_capacity(end + suffix.len());
    out.push_str(&s[..end]);
    out.push_str(suffix);
    out
}

fn sanitize_summary_value(val: &Value) -> Value {
    match val {
        Value::Object(map) => {
            let mut out = serde_json::Map::with_capacity(map.len());
            for (k, v) in map {
                if OMITTED_BASE64_KEYS.contains(&k.as_str()) {
                    if let Value::String(s) = v {
                        out.insert(k.clone(), Value::String(format!("[omitted {} bytes]", s.len())));
                        continue;
                    }
                }
                out.insert(k.clone(), sanitize_summary_value(v));
            }
            Value::Object(out)
        }
        Value::Array(items) => Value::Array(items.iter().map(sanitize_summary_value).collect()),
        Value::String(s) => Value::String(truncate_utf8(s, 4_000, "...[truncated]")),
        other => other.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn json_summary_preserves_fields_and_omits_base64() {
        let payload = json!({
            "enabled": true,
            "permissions": { "accessibility": "granted" },
            "dataBase64": "AAAA".repeat(20),
        });
        let res = McpToolCallResult::with_json_summary("computer_status", payload.clone());
        assert!(!res.is_error);
        let text = &res.content[0].text;
        assert!(text.contains("\"enabled\":true"));
        assert!(text.contains("\"accessibility\":\"granted\""));
        assert!(text.contains("[omitted 80 bytes]"));
        assert!(!text.contains("AAAAAAAA"));
        assert_eq!(res.structured_content, Some(payload));
    }

    #[test]
    fn json_summary_truncates_utf8_safely() {
        let long_zh = "中文测试".repeat(1200);
        let res = McpToolCallResult::with_json_summary("browser_read", json!({ "text": long_zh }));
        let text = &res.content[0].text;
        assert!(text.contains("...[truncated]"));
        assert!(text.len() <= 12_100);
    }
}
