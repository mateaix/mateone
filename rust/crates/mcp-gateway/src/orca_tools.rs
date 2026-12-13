use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

use crate::host::McpGatewayHost;
use crate::jsonrpc::{McpToolCallResult, McpToolDefinition};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct McpOrcaDoc {
    #[serde(default)]
    teams: Vec<McpOrcaTeam>,
    #[serde(default)]
    saved_teams: Vec<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct McpOrcaMessage {
    id: String,
    team_id: String,
    #[serde(default)]
    worker_id: Option<String>,
    sender_name: String,
    kind: String,
    content: String,
    #[serde(default)]
    gate_status: Option<String>,
    created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct McpOrcaWorker {
    id: String,
    team_id: String,
    name: String,
    role: String,
    harness: String,
    #[serde(default)]
    model_id: Option<String>,
    #[serde(default)]
    worktree_path: String,
    #[serde(default)]
    worktree_branch: Option<String>,
    #[serde(default)]
    host_device_id: Option<String>,
    #[serde(default = "default_perm")]
    permission_mode: String,
    #[serde(default)]
    companion_id: Option<String>,
    #[serde(default = "default_status")]
    status: String,
    #[serde(default)]
    assigned_task: Option<String>,
    #[serde(default)]
    last_report_text: Option<String>,
    #[serde(default)]
    last_report_at_ms: Option<i64>,
    #[serde(default)]
    attention_ack_at_ms: Option<i64>,
    created_at_ms: i64,
    updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct McpOrcaTeam {
    id: String,
    session_id: String,
    title: String,
    lead_harness: String,
    #[serde(default = "default_active")]
    status: String,
    #[serde(default)]
    workers: Vec<McpOrcaWorker>,
    #[serde(default)]
    messages: Vec<McpOrcaMessage>,
    #[serde(default)]
    last_synthesis: Option<String>,
    #[serde(default)]
    last_synthesis_at_ms: Option<i64>,
    created_at_ms: i64,
    updated_at_ms: i64,
}

fn default_perm() -> String {
    "default".to_string()
}

fn default_status() -> String {
    "waiting".to_string()
}

fn default_active() -> String {
    "active".to_string()
}

pub fn default_orca_teams_path() -> PathBuf {
    let base = std::env::var("MATEONE_DATA_DIR")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            let home = std::env::var("HOME")
                .or_else(|_| std::env::var("USERPROFILE"))
                .unwrap_or_else(|_| ".".to_string());
            PathBuf::from(home).join(".mateone")
        });
    base.join("orca-teams.json")
}

fn load_orca_doc(path: &Path) -> McpOrcaDoc {
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<McpOrcaDoc>(&raw).ok())
        .unwrap_or_default()
}

fn save_orca_doc(path: &Path, doc: &McpOrcaDoc) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("json.tmp");
    let body = serde_json::to_string_pretty(doc).map_err(|e| e.to_string())?;
    fs::write(&tmp, body).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn install_orca_tools(host: &Arc<McpGatewayHost>) {
    install_orca_tools_with_path(host, Arc::new(default_orca_teams_path));
}

pub fn install_orca_tools_with_path<F>(host: &Arc<McpGatewayHost>, resolve_path: Arc<F>)
where
    F: Fn() -> PathBuf + Send + Sync + 'static,
{
    let server_id = Some("orca-orchestration".to_string());

    let p1 = Arc::clone(&resolve_path);
    host.register_tool(
        McpToolDefinition {
            name: "orca_list_teams".to_string(),
            description: "List active Orca multi-agent teams, their workers, and pending gates"
                .to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {}
            }),
            server_id: server_id.clone(),
        },
        Arc::new(move |_| {
            let doc = load_orca_doc(&p1());
            let summary: Vec<Value> = doc
                .teams
                .iter()
                .map(|t| {
                    json!({
                        "id": t.id,
                        "title": t.title,
                        "leadHarness": t.lead_harness,
                        "workerCount": t.workers.len(),
                        "pendingGates": t.messages.iter().filter(|m| m.kind == "gate" && m.gate_status.as_deref() == Some("pending")).count(),
                    })
                })
                .collect();
            McpToolCallResult::text(
                format!("Found {} Orca team(s)", summary.len()),
                Some(json!({ "teams": summary })),
            )
        }),
    );

    let p2 = Arc::clone(&resolve_path);
    host.register_tool(
        McpToolDefinition {
            name: "orca_create_team".to_string(),
            description: "Create a new persistent Orca multi-agent team".to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "title": { "type": "string" },
                    "leadHarness": { "type": "string" },
                    "sessionId": { "type": "string" }
                },
                "required": ["title"]
            }),
            server_id: server_id.clone(),
        },
        Arc::new(move |args| {
            let title = args.get("title").and_then(Value::as_str).unwrap_or("Orca Team").trim();
            if title.is_empty() {
                return McpToolCallResult::error("title is required");
            }
            let lead = args
                .get("leadHarness")
                .and_then(Value::as_str)
                .unwrap_or("claude-code")
                .trim();
            let now = Utc::now().timestamp_millis();
            let sid = args
                .get("sessionId")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("sess_orca_{}", &Uuid::new_v4().simple().to_string()[..8]));
            let path = p2();
            let mut doc = load_orca_doc(&path);
            let team = McpOrcaTeam {
                id: format!("orca_{}", &Uuid::new_v4().simple().to_string()[..12]),
                session_id: sid,
                title: title.to_string(),
                lead_harness: lead.to_string(),
                status: "active".to_string(),
                workers: Vec::new(),
                messages: Vec::new(),
                last_synthesis: None,
                last_synthesis_at_ms: None,
                created_at_ms: now,
                updated_at_ms: now,
            };
            let out = serde_json::to_value(&team).unwrap_or(Value::Null);
            doc.teams.insert(0, team);
            if let Err(e) = save_orca_doc(&path, &doc) {
                return McpToolCallResult::error(e);
            }
            McpToolCallResult::text(format!("Created Orca team {}", out["id"]), Some(out))
        }),
    );

    let p3 = Arc::clone(&resolve_path);
    host.register_tool(
        McpToolDefinition {
            name: "orca_spawn_worker".to_string(),
            description: "Spawn a specialized worker inside an Orca team".to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "teamId": { "type": "string" },
                    "name": { "type": "string" },
                    "role": { "type": "string" },
                    "harnessKind": { "type": "string" },
                    "modelId": { "type": "string" },
                    "permissionMode": { "type": "string" },
                    "worktreePath": { "type": "string" }
                },
                "required": ["teamId", "name", "role"]
            }),
            server_id: server_id.clone(),
        },
        Arc::new(move |args| {
            let team_id = args.get("teamId").and_then(Value::as_str).unwrap_or("");
            let name = args.get("name").and_then(Value::as_str).unwrap_or("").trim();
            let role = args.get("role").and_then(Value::as_str).unwrap_or("implementer").trim();
            let harness = args
                .get("harnessKind")
                .or_else(|| args.get("harness"))
                .and_then(Value::as_str)
                .unwrap_or("codex")
                .trim();
            if team_id.is_empty() || name.is_empty() {
                return McpToolCallResult::error("teamId and name are required");
            }
            let path = p3();
            let mut doc = load_orca_doc(&path);
            let Some(team) = doc.teams.iter_mut().find(|t| t.id == team_id) else {
                return McpToolCallResult::error("team_not_found");
            };
            let now = Utc::now().timestamp_millis();
            let perm = args
                .get("permissionMode")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
                .unwrap_or_else(|| {
                    if role.to_lowercase().contains("review") || role.to_lowercase().contains("arch") {
                        "plan".to_string()
                    } else {
                        "default".to_string()
                    }
                });
            let worker = McpOrcaWorker {
                id: format!("wrk_{}", &Uuid::new_v4().simple().to_string()[..12]),
                team_id: team_id.to_string(),
                name: name.to_string(),
                role: role.to_string(),
                harness: harness.to_string(),
                model_id: args.get("modelId").and_then(Value::as_str).map(|s| s.to_string()),
                worktree_path: args
                    .get("worktreePath")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string(),
                worktree_branch: None,
                host_device_id: None,
                permission_mode: perm.clone(),
                companion_id: None,
                status: "waiting".to_string(),
                assigned_task: None,
                last_report_text: None,
                last_report_at_ms: None,
                attention_ack_at_ms: None,
                created_at_ms: now,
                updated_at_ms: now,
            };
            let wid = worker.id.clone();
            let out = serde_json::to_value(&worker).unwrap_or(Value::Null);
            team.workers.push(worker);
            team.messages.push(McpOrcaMessage {
                id: format!("omsg_{}", &Uuid::new_v4().simple().to_string()[..12]),
                team_id: team_id.to_string(),
                worker_id: Some(wid),
                sender_name: name.to_string(),
                kind: "system".to_string(),
                content: format!("Spawned via MCP as {} ({} · {}).", role, harness, perm),
                gate_status: None,
                created_at_ms: now,
            });
            team.updated_at_ms = now;
            if let Err(e) = save_orca_doc(&path, &doc) {
                return McpToolCallResult::error(e);
            }
            McpToolCallResult::text(format!("Spawned worker {}", name), Some(out))
        }),
    );

    let p4 = Arc::clone(&resolve_path);
    host.register_tool(
        McpToolDefinition {
            name: "orca_post_message".to_string(),
            description:
                "Post a coordination message, question, synthesis, or human approval gate on an Orca team"
                    .to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "teamId": { "type": "string" },
                    "kind": { "type": "string", "enum": ["plan", "dispatch", "report", "question", "gate", "synthesis", "system"] },
                    "content": { "type": "string" },
                    "workerId": { "type": "string" },
                    "senderName": { "type": "string" }
                },
                "required": ["teamId", "kind", "content"]
            }),
            server_id: server_id.clone(),
        },
        Arc::new(move |args| {
            let team_id = args.get("teamId").and_then(Value::as_str).unwrap_or("");
            let kind = args.get("kind").and_then(Value::as_str).unwrap_or("system");
            let content = args.get("content").and_then(Value::as_str).unwrap_or("").trim();
            if team_id.is_empty() || content.is_empty() {
                return McpToolCallResult::error("teamId and content are required");
            }
            let path = p4();
            let mut doc = load_orca_doc(&path);
            let Some(team) = doc.teams.iter_mut().find(|t| t.id == team_id) else {
                return McpToolCallResult::error("team_not_found");
            };
            let now = Utc::now().timestamp_millis();
            let worker_id = args.get("workerId").and_then(Value::as_str).map(|s| s.to_string());
            if kind == "gate" || kind == "question" {
                if let Some(ref wid) = worker_id {
                    if let Some(w) = team.workers.iter_mut().find(|w| &w.id == wid) {
                        w.status = "blocked".to_string();
                        w.last_report_at_ms = Some(now);
                        w.updated_at_ms = now;
                    }
                }
            }
            if kind == "synthesis" {
                team.last_synthesis = Some(content.to_string());
                team.last_synthesis_at_ms = Some(now);
            }
            let msg = McpOrcaMessage {
                id: format!("omsg_{}", &Uuid::new_v4().simple().to_string()[..12]),
                team_id: team_id.to_string(),
                worker_id,
                sender_name: args
                    .get("senderName")
                    .and_then(Value::as_str)
                    .unwrap_or("MCP Agent")
                    .to_string(),
                kind: kind.to_string(),
                content: content.to_string(),
                gate_status: if kind == "gate" {
                    Some("pending".to_string())
                } else {
                    None
                },
                created_at_ms: now,
            };
            let out = serde_json::to_value(&msg).unwrap_or(Value::Null);
            team.messages.push(msg);
            team.updated_at_ms = now;
            if let Err(e) = save_orca_doc(&path, &doc) {
                return McpToolCallResult::error(e);
            }
            McpToolCallResult::text(format!("Posted {} message on team {}", kind, team_id), Some(out))
        }),
    );

    let p5 = Arc::clone(&resolve_path);
    host.register_tool(
        McpToolDefinition {
            name: "orca_resolve_gate".to_string(),
            description: "Approve or reject a pending Orca human gate".to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "teamId": { "type": "string" },
                    "messageId": { "type": "string" },
                    "approved": { "type": "boolean" },
                    "note": { "type": "string" }
                },
                "required": ["teamId", "messageId", "approved"]
            }),
            server_id,
        },
        Arc::new(move |args| {
            let team_id = args.get("teamId").and_then(Value::as_str).unwrap_or("");
            let msg_id = args.get("messageId").and_then(Value::as_str).unwrap_or("");
            let approved = args.get("approved").and_then(Value::as_bool).unwrap_or(false);
            let path = p5();
            let mut doc = load_orca_doc(&path);
            let Some(team) = doc.teams.iter_mut().find(|t| t.id == team_id) else {
                return McpToolCallResult::error("team_not_found");
            };
            let Some(pos) = team.messages.iter().position(|m| m.id == msg_id) else {
                return McpToolCallResult::error("gate_not_found");
            };
            let now = Utc::now().timestamp_millis();
            team.messages[pos].gate_status = Some(if approved {
                "approved".to_string()
            } else {
                "rejected".to_string()
            });
            if let Some(ref wid) = team.messages[pos].worker_id.clone() {
                if let Some(w) = team.workers.iter_mut().find(|w| &w.id == wid) {
                    w.status = if approved { "waiting" } else { "error" }.to_string();
                    w.attention_ack_at_ms = Some(now);
                    w.updated_at_ms = now;
                }
            }
            let out = serde_json::to_value(&team.messages[pos]).unwrap_or(Value::Null);
            team.updated_at_ms = now;
            if let Err(e) = save_orca_doc(&path, &doc) {
                return McpToolCallResult::error(e);
            }
            McpToolCallResult::text(
                format!("Gate {} {}", msg_id, if approved { "approved" } else { "rejected" }),
                Some(out),
            )
        }),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mcp_orca_tools_roundtrip_team_worker_gate_and_resolve() {
        let dir = std::env::temp_dir().join(format!("mateone-mcp-orca-{}", Uuid::new_v4().simple()));
        let path = dir.join("orca-teams.json");
        let p_clone = path.clone();

        let host = Arc::new(McpGatewayHost::new());
        install_orca_tools_with_path(&host, Arc::new(move || p_clone.clone()));

        let tools = host.list_tools();
        assert!(tools.iter().any(|t| t.name == "orca_list_teams"));
        assert!(tools.iter().any(|t| t.name == "orca_create_team"));
        assert!(tools.iter().any(|t| t.name == "orca_spawn_worker"));
        assert!(tools.iter().any(|t| t.name == "orca_post_message"));
        assert!(tools.iter().any(|t| t.name == "orca_resolve_gate"));

        let created = host
            .call_tool(
                "orca_create_team",
                json!({ "title": "MCP Native Squad", "leadHarness": "claude-code" }),
            )
            .unwrap();
        assert!(!created.is_error);
        let team_id = created.structured_content.as_ref().unwrap()["id"]
            .as_str()
            .unwrap()
            .to_string();

        let spawned = host
            .call_tool(
                "orca_spawn_worker",
                json!({
                    "teamId": team_id,
                    "name": "sec-auditor",
                    "role": "reviewer",
                    "harnessKind": "deepseek-harness"
                }),
            )
            .unwrap();
        assert!(!spawned.is_error);
        let worker_id = spawned.structured_content.as_ref().unwrap()["id"]
            .as_str()
            .unwrap()
            .to_string();

        let gated = host
            .call_tool(
                "orca_post_message",
                json!({
                    "teamId": team_id,
                    "workerId": worker_id,
                    "kind": "gate",
                    "content": "Approve DB drop?"
                }),
            )
            .unwrap();
        assert!(!gated.is_error);
        let msg_id = gated.structured_content.as_ref().unwrap()["id"]
            .as_str()
            .unwrap()
            .to_string();

        let resolved = host
            .call_tool(
                "orca_resolve_gate",
                json!({
                    "teamId": team_id,
                    "messageId": msg_id,
                    "approved": true,
                    "note": "Verified"
                }),
            )
            .unwrap();
        assert!(!resolved.is_error);
        assert_eq!(
            resolved.structured_content.as_ref().unwrap()["gateStatus"].as_str(),
            Some("approved")
        );

        let listed = host.call_tool("orca_list_teams", json!({})).unwrap();
        assert_eq!(listed.structured_content.unwrap()["teams"].as_array().unwrap().len(), 1);
        let _ = fs::remove_dir_all(&dir);
    }
}
