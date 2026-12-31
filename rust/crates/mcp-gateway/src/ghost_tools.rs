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

    pub fn resolve_plugin_tool_call(
        &self,
        plugin_id: &str,
        tool_name: &str,
    ) -> Result<Option<ToolHandler>, McpToolCallResult> {
        let Some(entry) = self.get_plugin(plugin_id) else {
            return Err(McpToolCallResult::error(format!(
                "Ghost plugin '{}' not found",
                plugin_id
            )));
        };
        if !entry.enabled {
            return Err(McpToolCallResult::error(format!(
                "Ghost plugin '{}' is disabled",
                plugin_id
            )));
        }
        let tool_declared = entry
            .manifest
            .tools
            .as_ref()
            .is_some_and(|tools| tools.iter().any(|t| t.name == tool_name));
        if !tool_declared {
            return Err(McpToolCallResult::error(format!(
                "Tool '{}' is not declared by ghost plugin '{}'",
                tool_name, plugin_id
            )));
        }
        Ok(self
            .handlers
            .read()
            .get(&(plugin_id.to_string(), tool_name.to_string()))
            .cloned())
    }

    pub fn call_plugin_tool(
        &self,
        plugin_id: &str,
        tool_name: &str,
        arguments: Value,
    ) -> McpToolCallResult {
        let handler = match self.resolve_plugin_tool_call(plugin_id, tool_name) {
            Ok(h) => h,
            Err(err) => return err,
        };
        if let Some(handler) = handler {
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

    /// Registers the 5 live built-in local plugins so `plugin_list`, `plugin_info`,
    /// and `plugin_manual` report real zero-config capabilities on `:8084/mcp`.
    pub fn register_builtin_plugins(&self) {
        use mateone_core::protocol::plugin::{
            GhostLaunchMode, GhostManifestLocales, GhostToolDecl, GHOST_MANIFEST_SCHEMA_VERSION,
        };
        let tool = |name: &str, desc: &str| GhostToolDecl {
            name: name.to_string(),
            description: desc.to_string(),
            parameters: None,
            exposure: Some("public".to_string()),
            approval: Some("auto".to_string()),
        };
        let builtins: Vec<(GhostManifest, &str)> = vec![
            (
                GhostManifest {
                    id: "mateone-docs".to_string(),
                    schema_version: GHOST_MANIFEST_SCHEMA_VERSION,
                    name: "MateOne Docs & Outline".to_string(),
                    version: "1.0.0".to_string(),
                    summary: Some("Extract Markdown ATX outlines and convert CSV into normalized Markdown tables.".to_string()),
                    launch_mode: Some(GhostLaunchMode::Resident),
                    locales: Some(GhostManifestLocales { en: "MateOne Docs & Outline".into(), zh_cn: Some("文档解析与大纲工具".into()), ja: None, es: None, ko: None }),
                    panel: None,
                    main_view: None,
                    task_view: None,
                    tools: Some(vec![
                        tool("doc_outline", "Extract structured ATX headings from Markdown content"),
                        tool("doc_csv_to_table", "Parse CSV text and render a normalized Markdown table"),
                    ]),
                    agent_settings: None,
                    host_tools: None,
                },
                "# MateOne Docs & Outline\n\nUse `doc_outline` to inspect heading hierarchy in Markdown drafts and `doc_csv_to_table` to normalize pasted CSV data into clean Markdown tables.",
            ),
            (
                GhostManifest {
                    id: "mateone-memory".to_string(),
                    schema_version: GHOST_MANIFEST_SCHEMA_VERSION,
                    name: "MateOne Persistent Memory".to_string(),
                    version: "2.0.0".to_string(),
                    summary: Some("Obsidian-compatible Knowledge Vault (~/.mateone/vault/) with DLP scrubbing, PPR graph recall, low-risk auto-evolution, and Beta feedback.".to_string()),
                    launch_mode: Some(GhostLaunchMode::Resident),
                    locales: Some(GhostManifestLocales { en: "MateOne Persistent Memory".into(), zh_cn: Some("跨会话知识库与记忆沉淀".into()), ja: None, es: None, ko: None }),
                    panel: None,
                    main_view: None,
                    task_view: None,
                    tools: Some(vec![
                        tool("memory_search", "Hybrid retrieve (BM25 + Semantic + PPR + ACT-R + MMR) from local Knowledge Vault"),
                        tool("memory_save", "Save a DLP-scrubbed Markdown note into ~/.mateone/vault/ and sync wikilinks"),
                        tool("memory_evolve", "Crystallize/auto-evolve SSH, DB, Repo, or Runbook entities (low-risk auto, high-risk inbox review)"),
                        tool("memory_feedback", "Record verified/helped/injected/dismissed utility feedback to sharpen recall"),
                        tool("memory_vault_sync", "Bidirectionally sync ~/.mateone/vault/ Markdown files, SSH/DB entities, and [[wikilink]] edges"),
                    ]),
                    agent_settings: None,
                    host_tools: None,
                },
                "# MateOne Knowledge Vault & Memory\n\n- `memory_search`: Hybrid retrieve (BM25 + Semantic + PPR + ACT-R + MMR) returning L1/L0 context.\n- `memory_save`: Save a durable, DLP-scrubbed note to `~/.mateone/vault/`.\n- `memory_evolve`: Create or auto-evolve entity archives (`ssh_host`, `database`, `repo_module`, `runbook`, `incident`); low-risk fields auto-evolve in place, high-risk contradictions queue in `inbox/`.\n- `memory_feedback`: Strengthen or decay recall utility (`verified`, `helped`, `injected`, `dismissed`).\n- `memory_vault_sync`: Sync Markdown files, SSH/DB metadata, and `[[wikilink]]` graph edges.",
            ),
            (
                GhostManifest {
                    id: "mateone-projects".to_string(),
                    schema_version: GHOST_MANIFEST_SCHEMA_VERSION,
                    name: "MateOne Project Specs & Discovery".to_string(),
                    version: "1.0.0".to_string(),
                    summary: Some("Discover local MateOne managed projects and read REQUIREMENTS/ARCHITECTURE/CONVENTIONS/PLAN specs.".to_string()),
                    launch_mode: Some(GhostLaunchMode::Resident),
                    locales: Some(GhostManifestLocales { en: "MateOne Project Specs & Discovery".into(), zh_cn: Some("项目管理与规范读取".into()), ja: None, es: None, ko: None }),
                    panel: None,
                    main_view: None,
                    task_view: None,
                    tools: Some(vec![
                        tool("project_list", "List local MateOne managed projects with task counts"),
                        tool("project_read_spec", "Read allowlisted project spec docs safely"),
                    ]),
                    agent_settings: None,
                    host_tools: None,
                },
                "# MateOne Project Specs & Discovery\n\nUse `project_list` to discover projects under `~/MateOneProjects` and `project_read_spec` to inspect project specs safely without path traversal.",
            ),
            (
                GhostManifest {
                    id: "mateone-browser".to_string(),
                    schema_version: GHOST_MANIFEST_SCHEMA_VERSION,
                    name: "MateOne Browser Automation".to_string(),
                    version: "1.1.0".to_string(),
                    summary: Some("Control your paired Chrome/Edge browser via MateOne MV3 extension or managed sessions with domain policies and tab ownership isolation.".to_string()),
                    launch_mode: Some(GhostLaunchMode::OnDemand),
                    locales: Some(GhostManifestLocales { en: "MateOne Browser Automation".into(), zh_cn: Some("浏览器自动化引擎".into()), ja: Some("ブラウザ自動化".into()), es: Some("Automatización del navegador".into()), ko: Some("브라우저 자동화".into()) }),
                    panel: None,
                    main_view: None,
                    task_view: None,
                    tools: Some(vec![
                        tool("browser_status", "Get browser automation target and connected Chrome/Edge extension status"),
                        tool("browser_tabs", "List open browser tabs with owner='mateone' vs owner='user'"),
                        tool("browser_open", "Open an allowlisted http/https URL in a background MateOne window"),
                        tool("browser_navigate", "Navigate a MateOne-owned tab to an allowlisted http/https URL"),
                        tool("browser_snapshot", "Capture a compact DOM/interactive snapshot across Shadow DOM and same-origin iframes"),
                        tool("browser_act", "Interact with a page element by ref or CSS selector"),
                        tool("browser_extract", "Extract structured data from a page using CSS selectors"),
                        tool("browser_screenshot", "Capture a viewport screenshot of the target tab"),
                        tool("browser_evaluate", "Evaluate JavaScript inside the target tab"),
                        tool("browser_upload", "Safely upload local files to an <input type=file> on a MateOne-owned tab"),
                        tool("browser_console", "Read captured console logs on a MateOne-managed tab"),
                        tool("browser_requests", "Read captured fetch/XHR requests (URLs redacted)"),
                        tool("browser_dialog", "Arm handling for alert/confirm/prompt dialogs on a MateOne-owned tab"),
                        tool("browser_start", "Start the isolated MateOne Chrome/Edge CDP browser"),
                        tool("browser_stop", "Stop the isolated MateOne Chrome/Edge CDP browser"),
                        tool("browser_read", "Read clean text and login-wall status from 1-4 allowlisted URLs"),
                        tool("browser_batch", "Execute 1-12 sequential browser steps in one call"),
                        tool("browser_pdf", "Export the active isolated browser page to PDF"),
                    ]),
                    agent_settings: None,
                    host_tools: None,
                },
                "# MateOne Browser Automation\n\nPair the MateOne Browser Bridge Chrome/Edge extension under **Settings → 自动操作** to let agents operate tabs in a dedicated background window reusing your login state. Use `browser_status`, `browser_tabs`, `browser_open`, `browser_navigate`, `browser_snapshot`, `browser_act`, `browser_extract`, `browser_screenshot`, and `browser_evaluate`.",
            ),
            (
                GhostManifest {
                    id: "mateone-computer".to_string(),
                    schema_version: GHOST_MANIFEST_SCHEMA_VERSION,
                    name: "MateOne Computer Use".to_string(),
                    version: "1.0.0".to_string(),
                    summary: Some("Opt-in desktop automation with OS permission checks, host-window refusal, blocked-hotkey guard, and snapshot-bound element tokens.".to_string()),
                    launch_mode: Some(GhostLaunchMode::OnDemand),
                    locales: Some(GhostManifestLocales { en: "MateOne Computer Use".into(), zh_cn: Some("电脑自动操作".into()), ja: Some("PC 自動操作".into()), es: Some("Control de escritorio".into()), ko: Some("컴퓨터 자동 조작".into()) }),
                    panel: None,
                    main_view: None,
                    task_view: None,
                    tools: Some(vec![
                        tool("computer_status", "Check Computer Use opt-in state and OS permissions"),
                        tool("computer_check_permissions", "Probe OS Accessibility and Screen Recording permissions"),
                        tool("computer_list_apps", "List running foreground desktop apps"),
                        tool("computer_list_windows", "List visible top-level windows"),
                        tool("computer_launch_app", "Launch an application by name or bundleId"),
                        tool("computer_get_desktop_state", "Capture primary screen screenshot with captureId"),
                        tool("computer_get_window_state", "Inspect window AX elements with snapshot tokens"),
                        tool("computer_click", "Click a window coordinate/token or authorized desktop"),
                        tool("computer_double_click", "Double-click a window target"),
                        tool("computer_right_click", "Right-click a window target"),
                        tool("computer_drag", "Drag between coordinates"),
                        tool("computer_type_text", "Type text (refuses secure password fields)"),
                        tool("computer_press_key", "Press a single named key"),
                        tool("computer_hotkey", "Press a safe keyboard shortcut"),
                        tool("computer_scroll", "Scroll inside the target window"),
                        tool("computer_bring_to_front", "Raise a non-host application window"),
                        tool("computer_set_window_frame", "Move or resize an application window"),
                        tool("computer_run_steps", "Execute up to 16 guarded window actions"),
                    ]),
                    agent_settings: None,
                    host_tools: None,
                },
                "# MateOne Computer Use\n\nOpt-in desktop control enabled under **Settings → 自动操作**. All actions enforce host-window refusal, blocked OS shortcuts, snapshot freshness, and password-field refusal.",
            ),
            (
                GhostManifest {
                    id: "mateone-android".to_string(),
                    schema_version: GHOST_MANIFEST_SCHEMA_VERSION,
                    name: "MateOne Android ADB".to_string(),
                    version: "1.0.0".to_string(),
                    summary: Some("Opt-in Android device automation over local ADB with strict serial, coordinate, and keyevent validation.".to_string()),
                    launch_mode: Some(GhostLaunchMode::OnDemand),
                    locales: Some(GhostManifestLocales { en: "MateOne Android ADB".into(), zh_cn: Some("Android 自动操作".into()), ja: Some("Android 自動操作".into()), es: Some("Automatización Android".into()), ko: Some("Android 자동 조작".into()) }),
                    panel: None,
                    main_view: None,
                    task_view: None,
                    tools: Some(vec![
                        tool("android_status", "Get Android ADB status and connected devices"),
                        tool("android_list_devices", "List connected Android devices"),
                        tool("android_get_state", "Capture an Android device screenshot"),
                        tool("android_tap", "Tap coordinates on an Android screen"),
                        tool("android_swipe", "Swipe between two coordinates"),
                        tool("android_type_text", "Type ASCII text via adb input text"),
                        tool("android_keyevent", "Send a validated KEYCODE_* event"),
                    ]),
                    agent_settings: None,
                    host_tools: None,
                },
                "# MateOne Android ADB\n\nOpt-in Android control enabled under **Settings → 自动操作**. Requires USB debugging and local `adb`.",
            ),
            (
                GhostManifest {
                    id: "mateone-db".to_string(),
                    schema_version: GHOST_MANIFEST_SCHEMA_VERSION,
                    name: "MateOne Database Connector".to_string(),
                    version: "1.0.0".to_string(),
                    summary: Some("Pure-Rust multi-database connector with 4-layer auto-detection, SSH tunnel support, AST-guarded SQL execution, and real data-source health inspection.".to_string()),
                    launch_mode: Some(GhostLaunchMode::Resident),
                    locales: Some(GhostManifestLocales { en: "MateOne Database Connector".into(), zh_cn: Some("多数据库连接器与巡检".into()), ja: Some("データベース接続・点検".into()), es: Some("Conector de bases de datos".into()), ko: Some("데이터베이스 커넥터".into()) }),
                    panel: None,
                    main_view: None,
                    task_view: None,
                    tools: Some(vec![
                        tool("db_discover", "Auto-discover database candidates from workspace, local ports, and Docker"),
                        tool("db_connections_list", "List configured database connections (passwords redacted)"),
                        tool("db_schema_inspect", "Inspect schemas, tables, columns, indexes, and foreign keys"),
                        tool("db_explain", "Run EXPLAIN on a SQL statement"),
                        tool("db_query_readonly", "Execute an AST-guarded read-only SQL query with auto LIMIT"),
                        tool("db_execute_guarded", "Propose or execute approved write/DDL SQL statements"),
                        tool("db_health_inspect", "Run real dialect-aware data-source health inspection"),
                    ]),
                    agent_settings: None,
                    host_tools: None,
                },
                "# MateOne Database Connector\n\nConnect PostgreSQL, MySQL/MariaDB/TiDB/OceanBase/PolarDB/StarRocks/Doris, SQLite, SQL Server, ClickHouse, Redis/Valkey, and MongoDB with automatic engine detection, OS Keyring credential storage, SSH tunnel forwarding, AST-level SQL Guard, and real health inspection.",
            ),
            (
                GhostManifest {
                    id: "mateone-ssh".to_string(),
                    schema_version: GHOST_MANIFEST_SCHEMA_VERSION,
                    name: "MateOne SSH & Ops".to_string(),
                    version: "1.0.0".to_string(),
                    summary: Some("Managed SSH hosts, SFTP, live metrics, logs, Docker/K8s probing, adversarial review, and batch ops.".to_string()),
                    launch_mode: Some(GhostLaunchMode::Resident),
                    locales: Some(GhostManifestLocales { en: "MateOne SSH & Ops".into(), zh_cn: Some("SSH 远程运维".into()), ja: Some("SSH 運用".into()), es: Some("SSH y operaciones".into()), ko: Some("SSH 운영".into()) }),
                    panel: None,
                    main_view: None,
                    task_view: None,
                    tools: Some(vec![
                        tool("ssh_hosts_list", "List managed SSH host assets with status and metadata"),
                        tool("ssh_host_connect", "Connect a managed SSH host asset"),
                        tool("ssh_sftp_list", "List files in a remote directory via SFTP"),
                        tool("ssh_sftp_read", "Read a remote text file via SFTP"),
                        tool("ssh_sftp_write", "Write a remote text file via SFTP"),
                        tool("ssh_metrics_collect", "Collect CPU, memory, disk, and load metrics"),
                        tool("ssh_logs_tail", "Tail logs on a managed SSH host"),
                        tool("ssh_service_manage", "Inspect or manage systemd services"),
                        tool("ssh_containers_probe", "Probe Docker containers and K8s pods"),
                        tool("ssh_review_propose", "Propose an adversarial command review"),
                        tool("ssh_review_status", "Check adversarial review approval status"),
                        tool("ssh_script_exec", "Execute an approved ops script"),
                        tool("ssh_batch_exec", "Execute an approved command across multiple hosts"),
                    ]),
                    agent_settings: None,
                    host_tools: None,
                },
                "# MateOne SSH & Ops\n\nOperate managed SSH hosts, SFTP files, live metrics, logs, Docker/K8s containers, and adversarial-reviewed commands.",
            ),
            (
                GhostManifest {
                    id: "mateone-artifacts".to_string(),
                    schema_version: GHOST_MANIFEST_SCHEMA_VERSION,
                    name: "MateOne Artifacts & 3D Studio".to_string(),
                    version: "1.0.0".to_string(),
                    summary: Some("Publish, inspect, diff, comment on, share, and compile versioned HTML/React/Docs/Slides/3D/Blender artifacts.".to_string()),
                    launch_mode: Some(GhostLaunchMode::Resident),
                    locales: Some(GhostManifestLocales { en: "MateOne Artifacts & 3D Studio".into(), zh_cn: Some("Artifacts 与 3D 工坊".into()), ja: Some("Artifacts・3D スタジオ".into()), es: Some("Artifacts y estudio 3D".into()), ko: Some("Artifacts 및 3D 스튜디오".into()) }),
                    panel: None,
                    main_view: None,
                    task_view: None,
                    tools: Some(vec![
                        tool("artifact_publish", "Publish or update a versioned Artifact"),
                        tool("artifact_read", "Read a versioned Artifact's files and metadata"),
                        tool("artifact_list", "List published Artifacts"),
                        tool("artifact_diff", "Diff two versions of an Artifact"),
                        tool("artifact_delete", "Delete an Artifact"),
                        tool("artifact_data", "Read or write structured Artifact data store"),
                        tool("artifact_comments", "Read or post spatial/text comments on an Artifact"),
                        tool("artifact_check", "Validate an Artifact's HTML/JS/3D structure"),
                        tool("artifact_share", "Create or revoke a share link for an Artifact"),
                        tool("artifact_templates", "List starter Artifact templates"),
                        tool("artifact_blender_compile", "Compile a Blender script artifact"),
                    ]),
                    agent_settings: None,
                    host_tools: None,
                },
                "# MateOne Artifacts & 3D Studio\n\nPublish rich interactive web apps, reports, slides, charts, and 3D scenes as versioned Artifacts.",
            ),
        ];

        for (manifest, manual) in builtins {
            let _ = self.register_manifest(manifest, Some(manual.to_string()));
        }
    }

    pub fn install_switchboard_tools(self: &Arc<Self>, host: &McpGatewayHost) {
        let reg_list = Arc::clone(self);
        host.register_tool(
            McpToolDefinition {
                name: "plugin_list".to_string(),
                description: "List registered MateOne plugins in the local host".to_string(),
                input_schema: serde_json::json!({
                    "type": "object",
                    "properties": {
                        "enabledOnly": { "type": "boolean" }
                    }
                }),
                server_id: Some("mateone-plugins".to_string()),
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
                    format!("Found {} plugins", count),
                    Some(serde_json::json!({ "plugins": items, "count": count })),
                )
            }),
        );

        let reg_info = Arc::clone(self);
        host.register_tool(
            McpToolDefinition {
                name: "plugin_info".to_string(),
                description: "Inspect MateOne plugin Manifest v3 metadata and declared tools"
                    .to_string(),
                input_schema: serde_json::json!({
                    "type": "object",
                    "properties": { "pluginId": { "type": "string" } },
                    "required": ["pluginId"]
                }),
                server_id: Some("mateone-plugins".to_string()),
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
                    None => McpToolCallResult::error(format!("Plugin '{}' not found", id)),
                }
            }),
        );

        let reg_manual = Arc::clone(self);
        host.register_tool(
            McpToolDefinition {
                name: "plugin_manual".to_string(),
                description: "Read the Markdown manual for a registered MateOne plugin".to_string(),
                input_schema: serde_json::json!({
                    "type": "object",
                    "properties": { "pluginId": { "type": "string" } },
                    "required": ["pluginId"]
                }),
                server_id: Some("mateone-plugins".to_string()),
            },
            Arc::new(move |args| {
                let Some(id) = args.get("pluginId").and_then(|v| v.as_str()) else {
                    return McpToolCallResult::error("pluginId is required");
                };
                let Some(entry) = reg_manual.get_plugin(id) else {
                    return McpToolCallResult::error(format!("Plugin '{}' not found", id));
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
                name: "plugin_call".to_string(),
                description: "Invoke a declared tool on an enabled MateOne plugin".to_string(),
                input_schema: serde_json::json!({
                    "type": "object",
                    "properties": {
                        "pluginId": { "type": "string" },
                        "toolName": { "type": "string" },
                        "arguments": { "type": "object" }
                    },
                    "required": ["pluginId", "toolName"]
                }),
                server_id: Some("mateone-plugins".to_string()),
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
            .call_tool("plugin_list", serde_json::json!({}))
            .expect("plugin_list");
        assert!(!list.is_error);
        assert_eq!(list.structured_content.unwrap()["count"], 1);

        let info = host
            .call_tool("plugin_info", serde_json::json!({ "pluginId": "notes-sync" }))
            .expect("plugin_info");
        assert!(!info.is_error);

        let manual = host
            .call_tool("plugin_manual", serde_json::json!({ "pluginId": "notes-sync" }))
            .expect("plugin_manual");
        assert!(manual.content[0].text.contains("Notes Sync Manual"));

        let call = host
            .call_tool(
                "plugin_call",
                serde_json::json!({
                    "pluginId": "notes-sync",
                    "toolName": "sync_now",
                    "arguments": { "force": true }
                }),
            )
            .expect("plugin_call");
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

    #[test]
    fn registers_all_five_builtin_plugins_with_valid_manifests() {
        let registry = GhostPluginRegistry::new();
        registry.register_builtin_plugins();
        let enabled = registry.list_plugins(true);
        assert_eq!(enabled.len(), 9);
        assert!(registry.get_plugin("mateone-teams").is_none());
        assert!(registry.get_plugin("mateone-db").is_some());
        assert!(registry.get_plugin("mateone-computer").is_some());
        assert!(registry.get_plugin("mateone-android").is_some());
        assert!(registry.get_plugin("mateone-ssh").is_some());
        assert!(registry.get_plugin("mateone-artifacts").is_some());
        let proj = registry
            .get_plugin("mateone-projects")
            .expect("mateone-projects registered");
        let names: Vec<_> = proj
            .manifest
            .tools
            .unwrap()
            .into_iter()
            .map(|t| t.name)
            .collect();
        assert_eq!(names, vec!["project_list", "project_read_spec"]);
        assert!(proj
            .manual_markdown
            .as_deref()
            .is_some_and(|m| m.contains("project_read_spec")));
    }
}
