use std::collections::HashMap;
use std::sync::Arc;

use mateone_core::protocol::plugin::{validate_ghost_manifest, GhostManifest};
use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::host::{McpGatewayHost, ToolHandler};
use crate::jsonrpc::{McpToolCallResult, McpToolDefinition};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GhostPluginEntry {
    pub manifest: GhostManifest,
    pub manual_markdown: Option<String>,
    pub enabled: bool,
}

#[derive(Default)]
pub struct GhostPluginRegistry {
    plugins: RwLock<HashMap<String, GhostPluginEntry>>,
    handlers: RwLock<HashMap<(String, String), ToolHandler>>,
}

impl GhostPluginRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register_manifest(
        &self,
        manifest: GhostManifest,
        manual_markdown: Option<String>,
    ) -> Result<(), Vec<String>> {
        validate_ghost_manifest(&manifest)?;
        let id = manifest.id.clone();
        self.plugins.write().insert(
            id,
            GhostPluginEntry {
                manifest,
                manual_markdown,
                enabled: true,
            },
        );
        Ok(())
    }

    pub fn set_enabled(&self, plugin_id: &str, enabled: bool) -> Result<(), String> {
        let mut guard = self.plugins.write();
        let entry = guard
            .get_mut(plugin_id)
            .ok_or_else(|| format!("Ghost plugin '{}' not found", plugin_id))?;
        entry.enabled = enabled;
        Ok(())
    }

    pub fn register_tool_handler(&self, plugin_id: &str, tool_name: &str, handler: ToolHandler) {
        self.handlers
            .write()
            .insert((plugin_id.to_string(), tool_name.to_string()), handler);
    }

    pub fn list_plugins(&self, enabled_only: bool) -> Vec<GhostPluginEntry> {
        let mut out: Vec<_> = self
            .plugins
            .read()
            .values()
            .filter(|e| !enabled_only || e.enabled)
            .cloned()
            .collect();
        out.sort_by(|a, b| a.manifest.id.cmp(&b.manifest.id));
        out
    }

    pub fn get_plugin(&self, plugin_id: &str) -> Option<GhostPluginEntry> {
        self.plugins.read().get(plugin_id).cloned()
    }

    pub fn call_plugin_tool(
        &self,
        plugin_id: &str,
        tool_name: &str,
        arguments: Value,
    ) -> McpToolCallResult {
        let Some(entry) = self.get_plugin(plugin_id) else {
            return McpToolCallResult::error(format!("Ghost plugin '{}' not found", plugin_id));
        };
        if !entry.enabled {
            return McpToolCallResult::error(format!("Ghost plugin '{}' is disabled", plugin_id));
        }
        let tool_declared = entry
            .manifest
            .tools
            .as_ref()
            .is_some_and(|tools| tools.iter().any(|t| t.name == tool_name));
        if !tool_declared {
            return McpToolCallResult::error(format!(
                "Tool '{}' is not declared by ghost plugin '{}'",
                tool_name, plugin_id
            ));
        }
        if let Some(handler) = self
            .handlers
            .read()
            .get(&(plugin_id.to_string(), tool_name.to_string()))
            .cloned()
        {
            return handler(arguments);
        }
        let payload = serde_json::json!({
            "pluginId": plugin_id,
            "toolName": tool_name,
            "arguments": arguments,
            "status": "dispatched"
        });
        McpToolCallResult::text(
            format!("Dispatched {}.{}", plugin_id, tool_name),
            Some(payload),
        )
    }

    pub fn install_switchboard_tools(self: &Arc<Self>, host: &McpGatewayHost) {
        let reg_list = Arc::clone(self);
        host.register_tool(
            McpToolDefinition {
                name: "ghost_list".to_string(),
                description: "List registered Ghost plugins in the switchboard".to_string(),
                input_schema: serde_json::json!({
                    "type": "object",
                    "properties": {
                        "enabledOnly": { "type": "boolean" }
                    }
                }),
                server_id: Some("ghost-switchboard".to_string()),
            },
            Arc::new(move |args| {
                let enabled_only = args
                    .get("enabledOnly")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let items: Vec<Value> = reg_list
                    .list_plugins(enabled_only)
                    .into_iter()
                    .map(|p| {
                        serde_json::json!({
                            "id": p.manifest.id,
                            "name": p.manifest.name,
                            "version": p.manifest.version,
                            "summary": p.manifest.summary,
                            "enabled": p.enabled,
                            "toolCount": p.manifest.tools.as_ref().map_or(0, |t| t.len())
                        })
                    })
                    .collect();
                let count = items.len();
                McpToolCallResult::text(
                    format!("Found {} ghost plugins", count),
                    Some(serde_json::json!({ "plugins": items, "count": count })),
                )
            }),
        );

        let reg_info = Arc::clone(self);
        host.register_tool(
            McpToolDefinition {
                name: "ghost_info".to_string(),
                description: "Inspect Ghost plugin manifest v3 metadata and declared tools"
                    .to_string(),
                input_schema: serde_json::json!({
                    "type": "object",
                    "properties": { "pluginId": { "type": "string" } },
                    "required": ["pluginId"]
                }),
                server_id: Some("ghost-switchboard".to_string()),
            },
            Arc::new(move |args| {
                let Some(id) = args.get("pluginId").and_then(|v| v.as_str()) else {
                    return McpToolCallResult::error("pluginId is required");
                };
                match reg_info.get_plugin(id) {
                    Some(entry) => McpToolCallResult::text(
                        format!("{} ({})", entry.manifest.name, entry.manifest.version),
                        serde_json::to_value(entry).ok(),
                    ),
                    None => McpToolCallResult::error(format!("Ghost plugin '{}' not found", id)),
                }
            }),
        );

        let reg_manual = Arc::clone(self);
        host.register_tool(
            McpToolDefinition {
                name: "ghost_manual".to_string(),
                description: "Read the Markdown manual for a registered Ghost plugin".to_string(),
                input_schema: serde_json::json!({
                    "type": "object",
                    "properties": { "pluginId": { "type": "string" } },
                    "required": ["pluginId"]
                }),
                server_id: Some("ghost-switchboard".to_string()),
            },
            Arc::new(move |args| {
                let Some(id) = args.get("pluginId").and_then(|v| v.as_str()) else {
                    return McpToolCallResult::error("pluginId is required");
                };
                let Some(entry) = reg_manual.get_plugin(id) else {
                    return McpToolCallResult::error(format!("Ghost plugin '{}' not found", id));
                };
                let manual = entry.manual_markdown.unwrap_or_else(|| {
                    let mut md = format!(
                        "# {} (`{}` v{})\n\n{}\n",
                        entry.manifest.name,
                        entry.manifest.id,
                        entry.manifest.version,
                        entry.manifest.summary.as_deref().unwrap_or("")
                    );
                    if let Some(tools) = &entry.manifest.tools {
                        md.push_str("\n## Tools\n");
                        for t in tools {
                            md.push_str(&format!("- `{}`: {}\n", t.name, t.description));
                        }
                    }
                    md
                });
                McpToolCallResult::text(
                    manual.clone(),
                    Some(serde_json::json!({ "pluginId": id, "markdown": manual })),
                )
            }),
        );

        let reg_call = Arc::clone(self);
        host.register_tool(
            McpToolDefinition {
                name: "ghost_call".to_string(),
                description: "Invoke a declared tool on an enabled Ghost plugin".to_string(),
                input_schema: serde_json::json!({
                    "type": "object",
                    "properties": {
                        "pluginId": { "type": "string" },
                        "toolName": { "type": "string" },
                        "arguments": { "type": "object" }
                    },
                    "required": ["pluginId", "toolName"]
                }),
                server_id: Some("ghost-switchboard".to_string()),
            },
            Arc::new(move |args| {
                let Some(plugin_id) = args.get("pluginId").and_then(|v| v.as_str()) else {
                    return McpToolCallResult::error("pluginId is required");
                };
                let Some(tool_name) = args.get("toolName").and_then(|v| v.as_str()) else {
                    return McpToolCallResult::error("toolName is required");
                };
                let tool_args = args
                    .get("arguments")
                    .cloned()
                    .unwrap_or_else(|| serde_json::json!({}));
                reg_call.call_plugin_tool(plugin_id, tool_name, tool_args)
            }),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mateone_core::protocol::plugin::{GhostManifest, GhostToolDecl, GHOST_MANIFEST_SCHEMA_VERSION};

    fn sample_manifest() -> GhostManifest {
        GhostManifest {
            id: "notes-sync".to_string(),
            schema_version: GHOST_MANIFEST_SCHEMA_VERSION,
            name: "Notes Sync".to_string(),
            version: "1.2.0".to_string(),
            summary: Some("Sync workspace notes".to_string()),
            launch_mode: None,
            locales: None,
            panel: None,
            main_view: None,
            task_view: None,
            tools: Some(vec![GhostToolDecl {
                name: "sync_now".to_string(),
                description: "Trigger immediate sync".to_string(),
                parameters: None,
                exposure: None,
                approval: None,
            }]),
            agent_settings: None,
            host_tools: None,
        }
    }

    #[test]
    fn ghost_switchboard_tools_roundtrip() {
        let host = McpGatewayHost::new();
        let registry = Arc::new(GhostPluginRegistry::new());
        registry.install_switchboard_tools(&host);
        registry
            .register_manifest(sample_manifest(), Some("## Notes Sync Manual".to_string()))
            .expect("valid manifest");

        let list = host
            .call_tool("ghost_list", serde_json::json!({}))
            .expect("ghost_list");
        assert!(!list.is_error);
        assert_eq!(list.structured_content.unwrap()["count"], 1);

        let info = host
            .call_tool("ghost_info", serde_json::json!({ "pluginId": "notes-sync" }))
            .expect("ghost_info");
        assert!(!info.is_error);

        let manual = host
            .call_tool("ghost_manual", serde_json::json!({ "pluginId": "notes-sync" }))
            .expect("ghost_manual");
        assert!(manual.content[0].text.contains("Notes Sync Manual"));

        let call = host
            .call_tool(
                "ghost_call",
                serde_json::json!({
                    "pluginId": "notes-sync",
                    "toolName": "sync_now",
                    "arguments": { "force": true }
                }),
            )
            .expect("ghost_call");
        assert!(!call.is_error);
        assert_eq!(call.structured_content.unwrap()["status"], "dispatched");
    }

    #[test]
    fn rejects_invalid_manifest_v3() {
        let mut bad = sample_manifest();
        bad.schema_version = 1;
        let registry = GhostPluginRegistry::new();
        assert!(registry.register_manifest(bad, None).is_err());
    }
}
