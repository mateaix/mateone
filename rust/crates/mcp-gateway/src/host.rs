use std::collections::HashMap;
use std::sync::Arc;

use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::jsonrpc::{
    JsonRpcRequest, JsonRpcResponse, McpResourceDefinition, McpToolCallResult, McpToolDefinition,
    INVALID_PARAMS, INVALID_REQUEST, METHOD_NOT_FOUND,
};

pub type ToolHandler = Arc<dyn Fn(Value) -> McpToolCallResult + Send + Sync>;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum McpTransportKind {
    Stdio,
    StreamableHttp,
    Sse,
    Internal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegisteredMcpServer {
    pub id: String,
    pub name: String,
    pub transport: McpTransportKind,
    pub endpoint_or_command: String,
    pub enabled: bool,
}

pub struct McpGatewayHost {
    servers: RwLock<HashMap<String, RegisteredMcpServer>>,
    tools: RwLock<HashMap<String, (McpToolDefinition, ToolHandler)>>,
    resources: RwLock<HashMap<String, McpResourceDefinition>>,
}

impl Default for McpGatewayHost {
    fn default() -> Self {
        Self::new()
    }
}

impl McpGatewayHost {
    pub fn new() -> Self {
        let host = Self {
            servers: RwLock::new(HashMap::new()),
            tools: RwLock::new(HashMap::new()),
            resources: RwLock::new(HashMap::new()),
        };
        host.register_default_tools();
        host
    }

    fn register_default_tools(&self) {
        self.register_tool(
            McpToolDefinition {
                name: "mateone_echo".to_string(),
                description: "Echo diagnostic payload through MCP JSON-RPC host".to_string(),
                input_schema: serde_json::json!({
                    "type": "object",
                    "properties": { "message": { "type": "string" } },
                    "required": ["message"]
                }),
                server_id: Some("internal".to_string()),
            },
            Arc::new(|args| {
                let msg = args
                    .get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                McpToolCallResult::text(
                    msg.clone(),
                    Some(serde_json::json!({ "echo": msg })),
                )
            }),
        );
    }

    pub fn register_server(&self, server: RegisteredMcpServer) {
        self.servers.write().insert(server.id.clone(), server);
    }

    pub fn list_servers(&self) -> Vec<RegisteredMcpServer> {
        let mut out: Vec<_> = self.servers.read().values().cloned().collect();
        out.sort_by(|a, b| a.name.cmp(&b.name));
        out
    }

    pub fn register_tool(&self, def: McpToolDefinition, handler: ToolHandler) {
        self.tools.write().insert(def.name.clone(), (def, handler));
    }

    pub fn list_tools(&self) -> Vec<McpToolDefinition> {
        let mut out: Vec<_> = self
            .tools
            .read()
            .values()
            .map(|(def, _)| def.clone())
            .collect();
        out.sort_by(|a, b| a.name.cmp(&b.name));
        out
    }

    pub fn register_resource(&self, res: McpResourceDefinition) {
        self.resources.write().insert(res.uri.clone(), res);
    }

    pub fn list_resources(&self) -> Vec<McpResourceDefinition> {
        let mut out: Vec<_> = self.resources.read().values().cloned().collect();
        out.sort_by(|a, b| a.uri.cmp(&b.uri));
        out
    }

    pub fn call_tool(&self, name: &str, args: Value) -> Result<McpToolCallResult, String> {
        let handler = {
            let guard = self.tools.read();
            guard.get(name).map(|(_, h)| Arc::clone(h))
        };
        match handler {
            Some(h) => Ok(h(args)),
            None => Err(format!("unknown MCP tool: {}", name)),
        }
    }

    pub fn handle_rpc(&self, req: JsonRpcRequest) -> JsonRpcResponse {
        let id = req.id.clone().unwrap_or(Value::Null);
        if req.jsonrpc != "2.0" {
            return JsonRpcResponse::err(id, INVALID_REQUEST, "jsonrpc must be '2.0'");
        }

        match req.method.as_str() {
            "initialize" => JsonRpcResponse::ok(
                id,
                serde_json::json!({
                    "protocolVersion": "2025-03-26",
                    "serverInfo": {
                        "name": "mateone-mcp-gateway",
                        "version": env!("CARGO_PKG_VERSION")
                    },
                    "capabilities": {
                        "tools": { "listChanged": true },
                        "resources": { "subscribe": false }
                    }
                }),
            ),
            "ping" => JsonRpcResponse::ok(id, serde_json::json!({})),
            "tools/list" => {
                let tools = self.list_tools();
                JsonRpcResponse::ok(id, serde_json::json!({ "tools": tools }))
            }
            "tools/call" => {
                let params = req.params.unwrap_or_else(|| serde_json::json!({}));
                let name = params.get("name").and_then(|v| v.as_str());
                let Some(tool_name) = name else {
                    return JsonRpcResponse::err(id, INVALID_PARAMS, "missing params.name");
                };
                let args = params
                    .get("arguments")
                    .cloned()
                    .unwrap_or_else(|| serde_json::json!({}));
                match self.call_tool(tool_name, args) {
                    Ok(res) => JsonRpcResponse::ok(id, serde_json::to_value(res).unwrap()),
                    Err(msg) => JsonRpcResponse::err(id, METHOD_NOT_FOUND, msg),
                }
            }
            "resources/list" => {
                let resources = self.list_resources();
                JsonRpcResponse::ok(id, serde_json::json!({ "resources": resources }))
            }
            "resources/read" => {
                let uri = req
                    .params
                    .as_ref()
                    .and_then(|p| p.get("uri"))
                    .and_then(|v| v.as_str());
                let Some(uri_str) = uri else {
                    return JsonRpcResponse::err(id, INVALID_PARAMS, "missing params.uri");
                };
                match self.resources.read().get(uri_str).cloned() {
                    Some(res) => JsonRpcResponse::ok(
                        id,
                        serde_json::json!({
                            "contents": [{
                                "uri": res.uri,
                                "mimeType": res.mime_type,
                                "text": res.content,
                            }]
                        }),
                    ),
                    None => JsonRpcResponse::err(id, METHOD_NOT_FOUND, "resource not found"),
                }
            }
            other => JsonRpcResponse::err(
                id,
                METHOD_NOT_FOUND,
                format!("unsupported JSON-RPC method: {}", other),
            ),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handles_initialize_tools_list_call_and_unknown_method() {
        let host = McpGatewayHost::new();

        let init = host.handle_rpc(JsonRpcRequest {
            jsonrpc: "2.0".to_string(),
            id: Some(serde_json::json!(1)),
            method: "initialize".to_string(),
            params: None,
        });
        assert!(init.error.is_none());
        assert_eq!(
            init.result.unwrap()["serverInfo"]["name"],
            "mateone-mcp-gateway"
        );

        let list = host.handle_rpc(JsonRpcRequest {
            jsonrpc: "2.0".to_string(),
            id: Some(serde_json::json!(2)),
            method: "tools/list".to_string(),
            params: None,
        });
        let tools = list.result.unwrap()["tools"].as_array().unwrap().clone();
        let echo = tools
            .iter()
            .find(|t| t["name"] == "mateone_echo")
            .expect("mateone_echo must be registered");
        assert!(echo.get("inputSchema").is_some(), "must emit camelCase inputSchema per MCP 2025-03-26");
        assert!(echo.get("input_schema").is_none());

        let call = host.handle_rpc(JsonRpcRequest {
            jsonrpc: "2.0".to_string(),
            id: Some(serde_json::json!(3)),
            method: "tools/call".to_string(),
            params: Some(serde_json::json!({
                "name": "mateone_echo",
                "arguments": { "message": "hello mcp" }
            })),
        });
        assert!(call.error.is_none());
        assert_eq!(call.result.unwrap()["content"][0]["text"], "hello mcp");

        let unknown = host.handle_rpc(JsonRpcRequest {
            jsonrpc: "2.0".to_string(),
            id: Some(serde_json::json!(4)),
            method: "unknown/method".to_string(),
            params: None,
        });
        assert_eq!(unknown.error.unwrap().code, METHOD_NOT_FOUND);
    }
}
