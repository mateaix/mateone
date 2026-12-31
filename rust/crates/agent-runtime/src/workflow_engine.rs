use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use chrono::Utc;
use mateone_collections::RwLock;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

use crate::exec::run_workspace_command;

const MAX_RUN_HISTORY: usize = 30;
const MAX_WORKSPACE_WORKFLOWS: usize = 32;
const MAX_WORKFLOW_FILE_BYTES: u64 = 256 * 1024;
const MAX_OUTPUT_CHARS: usize = 16_000;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WorkflowInputKind {
    #[default]
    String,
    Number,
    Boolean,
    Path,
    Enum,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowInputSpec {
    pub name: String,
    #[serde(rename = "type", default)]
    pub kind: WorkflowInputKind,
    #[serde(default)]
    pub required: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default)]
    pub sensitive: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum WorkflowStepAction {
    Shell {
        command: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        cwd: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        timeout_secs: Option<u64>,
    },
    Mcp {
        tool: String,
        #[serde(default)]
        args: Value,
    },
    Assert {
        var: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        contains: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        not_contains: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        equals: Option<String>,
    },
    Approval {
        message: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        preview_var: Option<String>,
    },
    Sleep {
        seconds: f64,
    },
    AgentPrompt {
        prompt: String,
    },
}

impl WorkflowStepAction {
    pub fn kind_name(&self) -> &'static str {
        match self {
            Self::Shell { .. } => "shell",
            Self::Mcp { .. } => "mcp",
            Self::Assert { .. } => "assert",
            Self::Approval { .. } => "approval",
            Self::Sleep { .. } => "sleep",
            Self::AgentPrompt { .. } => "agentPrompt",
        }
    }
}

fn extract_mcp_tool_error(body: &str) -> Option<String> {
    let val: Value = serde_json::from_str(body).ok()?;
    let is_err = val
        .get("isError")
        .or_else(|| val.get("is_error"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    if !is_err {
        return None;
    }
    let text = val
        .get("content")
        .and_then(Value::as_array)
        .and_then(|arr| {
            arr.iter()
                .filter_map(|item| item.get("text").and_then(Value::as_str))
                .next()
        })
        .or_else(|| val.get("error").and_then(Value::as_str))
        .unwrap_or("MCP tool returned isError=true");
    Some(text.to_string())
}

fn default_on_error() -> String {
    "abort".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowStep {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "default_on_error")]
    pub on_error: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub capture: Option<String>,
    pub action: WorkflowStepAction,
}

fn default_workflow_source() -> String {
    "user".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowDef {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "default_workflow_source")]
    pub source: String,
    #[serde(default)]
    pub app_ids: Vec<String>,
    #[serde(default)]
    pub plugin_ids: Vec<String>,
    #[serde(default)]
    pub inputs: Vec<WorkflowInputSpec>,
    #[serde(default)]
    pub steps: Vec<WorkflowStep>,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowStepTrace {
    pub step_id: String,
    pub step_name: String,
    pub kind: String,
    pub status: String,
    pub duration_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub captured_var: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub approval_message: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub handoff_prompt: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowRunRecord {
    pub id: String,
    pub workflow_id: String,
    pub workflow_name: String,
    pub workspace_root: String,
    pub status: String,
    #[serde(default)]
    pub dry_run: bool,
    #[serde(default)]
    pub inputs_masked: BTreeMap<String, String>,
    #[serde(default)]
    pub variables: BTreeMap<String, String>,
    #[serde(default)]
    pub steps: Vec<WorkflowStepTrace>,
    #[serde(default)]
    pub next_step_index: usize,
    pub started_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub finished_at: Option<i64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct PersistedWorkflowState {
    #[serde(default)]
    workflows: Vec<WorkflowDef>,
    #[serde(default)]
    runs: Vec<WorkflowRunRecord>,
}

pub struct WorkflowEngineStore {
    path: PathBuf,
    state: RwLock<PersistedWorkflowState>,
}

pub fn sanitize_workflow_id(raw: &str) -> Result<String, String> {
    let cleaned: String = raw
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if cleaned.is_empty() || cleaned.len() > 64 {
        return Err("Workflow id must contain 1-64 ASCII letters, digits, '-' or '_'".to_string());
    }
    Ok(cleaned.to_ascii_lowercase())
}

fn truncate_str(raw: &str, max_chars: usize) -> String {
    if raw.chars().count() <= max_chars {
        return raw.to_string();
    }
    let mut out: String = raw.chars().take(max_chars).collect();
    out.push_str("\n...[truncated]");
    out
}

pub fn redact_secrets(text: &str, secrets: &[String]) -> String {
    let mut out = text.to_string();
    for secret in secrets {
        if !secret.is_empty() {
            out = out.replace(secret, "[REDACTED]");
        }
    }
    out
}

pub fn interpolate_template(template: &str, vars: &BTreeMap<String, String>) -> String {
    let mut out = String::with_capacity(template.len());
    let mut rest = template;
    while let Some(open_idx) = rest.find("{{") {
        out.push_str(&rest[..open_idx]);
        let after_open = &rest[open_idx + 2..];
        if let Some(close_idx) = after_open.find("}}") {
            let key = after_open[..close_idx].trim();
            if let Some(val) = vars.get(key) {
                out.push_str(val);
            } else if let Some(stripped) = key.strip_prefix("inputs.") {
                if let Some(val) = vars.get(stripped) {
                    out.push_str(val);
                } else {
                    out.push_str(&format!("{{{{{key}}}}}"));
                }
            } else {
                out.push_str(&format!("{{{{{key}}}}}"));
            }
            rest = &after_open[close_idx + 2..];
        } else {
            out.push_str("{{");
            rest = after_open;
            break;
        }
    }
    out.push_str(rest);
    out
}

fn interpolate_json_value(val: &Value, vars: &BTreeMap<String, String>) -> Value {
    match val {
        Value::String(s) => Value::String(interpolate_template(s, vars)),
        Value::Array(items) => {
            Value::Array(items.iter().map(|i| interpolate_json_value(i, vars)).collect())
        }
        Value::Object(map) => {
            let mut next = serde_json::Map::with_capacity(map.len());
            for (k, v) in map {
                next.insert(k.clone(), interpolate_json_value(v, vars));
            }
            Value::Object(next)
        }
        _ => val.clone(),
    }
}

fn validate_and_resolve_inputs(
    specs: &[WorkflowInputSpec],
    provided: &Value,
    workspace_root: &str,
) -> Result<(BTreeMap<String, String>, BTreeMap<String, String>, Vec<String>), String> {
    let mut vars = BTreeMap::new();
    let mut masked = BTreeMap::new();
    let mut secrets = Vec::new();
    vars.insert("workspace".to_string(), workspace_root.to_string());

    let provided_map = provided.as_object();
    for spec in specs {
        let name = spec.name.trim();
        if name.is_empty() {
            continue;
        }
        let raw_val = provided_map
            .and_then(|m| m.get(name))
            .filter(|v| !v.is_null())
            .or(spec.default.as_ref());

        let Some(val) = raw_val else {
            if spec.required {
                return Err(format!("Missing required input: {name}"));
            }
            continue;
        };

        let string_val = match spec.kind {
            WorkflowInputKind::String | WorkflowInputKind::Path => match val {
                Value::String(s) => {
                    if spec.required && s.trim().is_empty() {
                        return Err(format!("Input '{name}' cannot be empty"));
                    }
                    s.clone()
                }
                _ => val.to_string(),
            },
            WorkflowInputKind::Number => match val {
                Value::Number(n) => n.to_string(),
                Value::String(s) => {
                    s.trim()
                        .parse::<f64>()
                        .map_err(|_| format!("Input '{name}' must be a valid number"))?;
                    s.trim().to_string()
                }
                _ => return Err(format!("Input '{name}' must be a number")),
            },
            WorkflowInputKind::Boolean => match val {
                Value::Bool(b) => b.to_string(),
                Value::String(s) => match s.trim().to_ascii_lowercase().as_str() {
                    "true" | "1" | "yes" => "true".to_string(),
                    "false" | "0" | "no" => "false".to_string(),
                    _ => return Err(format!("Input '{name}' must be true or false")),
                },
                _ => return Err(format!("Input '{name}' must be a boolean")),
            },
            WorkflowInputKind::Enum => {
                let s = match val {
                    Value::String(st) => st.clone(),
                    _ => return Err(format!("Input '{name}' must be one of the allowed options")),
                };
                if let Some(opts) = &spec.options {
                    if !opts.is_empty() && !opts.iter().any(|o| o == &s) {
                        return Err(format!(
                            "Input '{name}' must be one of: {}",
                            opts.join(", ")
                        ));
                    }
                }
                s
            }
        };

        vars.insert(name.to_string(), string_val.clone());
        vars.insert(format!("inputs.{name}"), string_val.clone());
        if spec.sensitive {
            if !string_val.is_empty() {
                secrets.push(string_val);
            }
            masked.insert(name.to_string(), "***".to_string());
        } else {
            masked.insert(name.to_string(), string_val);
        }
    }

    Ok((vars, masked, secrets))
}

pub fn builtin_workflows() -> Vec<WorkflowDef> {
    let ts = 0;
    vec![
        WorkflowDef {
            id: "dev-git-preflight".to_string(),
            name: "Git 提交前自检".to_string(),
            description: "确定性执行 git status 与最近提交检查，并附带人工确认闸门。".to_string(),
            source: "builtin".to_string(),
            app_ids: vec!["full-stack-dev".to_string(), "qa-testing".to_string()],
            plugin_ids: vec!["mateone-projects".to_string()],
            inputs: vec![WorkflowInputSpec {
                name: "count".to_string(),
                kind: WorkflowInputKind::Enum,
                required: false,
                default: Some(json!("5")),
                description: Some("展示最近提交条数".to_string()),
                sensitive: false,
                options: Some(vec!["3".to_string(), "5".to_string(), "10".to_string()]),
            }],
            steps: vec![
                WorkflowStep {
                    id: "git_status".to_string(),
                    name: "检查工作区变更".to_string(),
                    description: "执行 git status --short".to_string(),
                    on_error: "abort".to_string(),
                    capture: Some("status_out".to_string()),
                    action: WorkflowStepAction::Shell {
                        command: "git status --short".to_string(),
                        cwd: None,
                        timeout_secs: Some(10),
                    },
                },
                WorkflowStep {
                    id: "git_log".to_string(),
                    name: "查看最近提交".to_string(),
                    description: "执行 git log --oneline".to_string(),
                    on_error: "abort".to_string(),
                    capture: Some("log_out".to_string()),
                    action: WorkflowStepAction::Shell {
                        command: "git log -n {{inputs.count}} --oneline".to_string(),
                        cwd: None,
                        timeout_secs: Some(10),
                    },
                },
                WorkflowStep {
                    id: "preflight_gate".to_string(),
                    name: "发布前人工确认".to_string(),
                    description: "确认变更与提交历史符合预期".to_string(),
                    on_error: "abort".to_string(),
                    capture: None,
                    action: WorkflowStepAction::Approval {
                        message: "请确认工作区变更与最近提交记录是否就绪".to_string(),
                        preview_var: Some("status_out".to_string()),
                    },
                },
            ],
            created_at: ts,
            updated_at: ts,
        },
        WorkflowDef {
            id: "workspace-project-audit".to_string(),
            name: "项目结构与规范巡检".to_string(),
            description: "调用项目插件发现本地项目并检查仓库顶层清单。".to_string(),
            source: "builtin".to_string(),
            app_ids: vec!["full-stack-dev".to_string(), "project-manager".to_string()],
            plugin_ids: vec!["mateone-projects".to_string(), "mateone-docs".to_string()],
            inputs: vec![],
            steps: vec![
                WorkflowStep {
                    id: "list_projects".to_string(),
                    name: "读取项目清单 (MCP)".to_string(),
                    description: "调用 project_list".to_string(),
                    on_error: "continue".to_string(),
                    capture: Some("projects_out".to_string()),
                    action: WorkflowStepAction::Mcp {
                        tool: "project_list".to_string(),
                        args: json!({}),
                    },
                },
                WorkflowStep {
                    id: "top_files".to_string(),
                    name: "扫描当前目录".to_string(),
                    description: "列出工作区顶层文件".to_string(),
                    on_error: "abort".to_string(),
                    capture: Some("files_out".to_string()),
                    action: WorkflowStepAction::Shell {
                        command: if cfg!(target_os = "windows") {
                            "dir /B".to_string()
                        } else {
                            "ls -1".to_string()
                        },
                        cwd: None,
                        timeout_secs: Some(10),
                    },
                },
                WorkflowStep {
                    id: "check_non_empty".to_string(),
                    name: "校验目录非空".to_string(),
                    description: "确保输出不为空".to_string(),
                    on_error: "abort".to_string(),
                    capture: None,
                    action: WorkflowStepAction::Assert {
                        var: "files_out".to_string(),
                        contains: None,
                        not_contains: Some("No such file".to_string()),
                        equals: None,
                    },
                },
            ],
            created_at: ts,
            updated_at: ts,
        },
        WorkflowDef {
            id: "memory-topic-brief".to_string(),
            name: "记忆检索与方案简报".to_string(),
            description: "检索本地跨会话记忆后，一键转交对话生成结构化简报。".to_string(),
            source: "builtin".to_string(),
            app_ids: vec!["full-stack-dev".to_string(), "product-manager".to_string()],
            plugin_ids: vec!["mateone-memory".to_string()],
            inputs: vec![WorkflowInputSpec {
                name: "topic".to_string(),
                kind: WorkflowInputKind::String,
                required: true,
                default: Some(json!("architecture")),
                description: Some("检索主题关键词".to_string()),
                sensitive: false,
                options: None,
            }],
            steps: vec![
                WorkflowStep {
                    id: "search_mem".to_string(),
                    name: "检索历史记忆 (MCP)".to_string(),
                    description: "调用 memory_search".to_string(),
                    on_error: "continue".to_string(),
                    capture: Some("mem_hits".to_string()),
                    action: WorkflowStepAction::Mcp {
                        tool: "memory_search".to_string(),
                        args: json!({ "query": "{{inputs.topic}}", "limit": 5 }),
                    },
                },
                WorkflowStep {
                    id: "handoff_brief".to_string(),
                    name: "转交 AI 汇总简报".to_string(),
                    description: "基于检索结果在对话中提炼要点".to_string(),
                    on_error: "abort".to_string(),
                    capture: None,
                    action: WorkflowStepAction::AgentPrompt {
                        prompt: "请基于以下记忆检索结果，输出关于「{{inputs.topic}}」的结构化要点与行动建议：\n\n{{mem_hits}}".to_string(),
                    },
                },
            ],
            created_at: ts,
            updated_at: ts,
        },
        WorkflowDef {
            id: "ssh-fleet-check".to_string(),
            name: "SSH 主机资产探活".to_string(),
            description: "通过 SSH 插件列出当前已注册主机，便于后续批量巡检。".to_string(),
            source: "builtin".to_string(),
            app_ids: vec!["full-stack-dev".to_string()],
            plugin_ids: vec!["mateone-ssh".to_string()],
            inputs: vec![],
            steps: vec![WorkflowStep {
                id: "hosts_list".to_string(),
                name: "获取 SSH 主机清单 (MCP)".to_string(),
                description: "调用 ssh_hosts_list".to_string(),
                on_error: "abort".to_string(),
                capture: Some("hosts".to_string()),
                action: WorkflowStepAction::Mcp {
                    tool: "ssh_hosts_list".to_string(),
                    args: json!({}),
                },
            }],
            created_at: ts,
            updated_at: ts,
        },
        WorkflowDef {
            id: "db-daily-health-inspect".to_string(),
            name: "每日数据库健康巡检".to_string(),
            description: "执行真实元数据与统计视图巡检，检查连接池/锁等待/膨胀/索引健康，并交由 AI 生成修复报告。".to_string(),
            source: "builtin".to_string(),
            app_ids: vec!["full-stack-dev".to_string()],
            plugin_ids: vec!["mateone-db".to_string()],
            inputs: vec![WorkflowInputSpec {
                name: "connectionId".to_string(),
                kind: WorkflowInputKind::String,
                required: true,
                default: None,
                description: Some("数据库连接 ID 或名称".to_string()),
                sensitive: false,
                options: None,
            }],
            steps: vec![
                WorkflowStep {
                    id: "inspect".to_string(),
                    name: "运行数据源健康巡检 (MCP)".to_string(),
                    description: "调用 db_health_inspect".to_string(),
                    on_error: "abort".to_string(),
                    capture: Some("inspect_report".to_string()),
                    action: WorkflowStepAction::Mcp {
                        tool: "db_health_inspect".to_string(),
                        args: json!({ "connectionId": "{{inputs.connectionId}}" }),
                    },
                },
                WorkflowStep {
                    id: "assert_ok".to_string(),
                    name: "校验巡检报告完整性".to_string(),
                    description: "确保返回 healthScore 字段".to_string(),
                    on_error: "abort".to_string(),
                    capture: None,
                    action: WorkflowStepAction::Assert {
                        var: "inspect_report".to_string(),
                        contains: Some("healthScore".to_string()),
                        not_contains: None,
                        equals: None,
                    },
                },
                WorkflowStep {
                    id: "diagnose".to_string(),
                    name: "AI 汇总巡检结论与修复 SQL".to_string(),
                    description: "按 P0/P1/P2 输出可执行修复建议".to_string(),
                    on_error: "abort".to_string(),
                    capture: None,
                    action: WorkflowStepAction::AgentPrompt {
                        prompt: "请基于以下真实数据库巡检数据，输出精炼的健康结论、P0/P1/P2 优先级整改清单及可执行 SQL 建议：\n\n{{inspect_report}}".to_string(),
                    },
                },
            ],
            created_at: ts,
            updated_at: ts,
        },
        WorkflowDef {
            id: "db-slow-sql-diagnosis".to_string(),
            name: "慢 SQL 根因定位".to_string(),
            description: "拉取慢查询巡检与目标库表结构，交由 AI 分析索引覆盖率并给出复合索引方案。".to_string(),
            source: "builtin".to_string(),
            app_ids: vec!["full-stack-dev".to_string()],
            plugin_ids: vec!["mateone-db".to_string()],
            inputs: vec![WorkflowInputSpec {
                name: "connectionId".to_string(),
                kind: WorkflowInputKind::String,
                required: true,
                default: None,
                description: Some("数据库连接 ID 或名称".to_string()),
                sensitive: false,
                options: None,
            }],
            steps: vec![
                WorkflowStep {
                    id: "inspect".to_string(),
                    name: "采集慢查询与统计信息 (MCP)".to_string(),
                    description: "调用 db_health_inspect".to_string(),
                    on_error: "abort".to_string(),
                    capture: Some("inspect_report".to_string()),
                    action: WorkflowStepAction::Mcp {
                        tool: "db_health_inspect".to_string(),
                        args: json!({ "connectionId": "{{inputs.connectionId}}" }),
                    },
                },
                WorkflowStep {
                    id: "schema".to_string(),
                    name: "拉取库表概览 (MCP)".to_string(),
                    description: "调用 db_schema_inspect".to_string(),
                    on_error: "continue".to_string(),
                    capture: Some("schema_summary".to_string()),
                    action: WorkflowStepAction::Mcp {
                        tool: "db_schema_inspect".to_string(),
                        args: json!({ "connectionId": "{{inputs.connectionId}}" }),
                    },
                },
                WorkflowStep {
                    id: "analyze".to_string(),
                    name: "AI 生成索引优化方案".to_string(),
                    description: "给出复合索引与改写建议".to_string(),
                    on_error: "abort".to_string(),
                    capture: None,
                    action: WorkflowStepAction::AgentPrompt {
                        prompt: "请结合巡检报告与表结构，定位慢 SQL 根因并给出具体复合索引或 SQL 改写建议（先解释 EXPLAIN 风险）：\n\n## 巡检\n{{inspect_report}}\n\n## Schema\n{{schema_summary}}".to_string(),
                    },
                },
            ],
            created_at: ts,
            updated_at: ts,
        },
        WorkflowDef {
            id: "db-migration-precheck".to_string(),
            name: "SQL 变更前风险预检".to_string(),
            description: "扫描当前工作区待提交的 SQL 变更并结合线上/测试库结构评估锁表与兼容性风险。".to_string(),
            source: "builtin".to_string(),
            app_ids: vec!["full-stack-dev".to_string()],
            plugin_ids: vec!["mateone-db".to_string()],
            inputs: vec![WorkflowInputSpec {
                name: "connectionId".to_string(),
                kind: WorkflowInputKind::String,
                required: true,
                default: None,
                description: Some("参考数据库（建议测试/只读库）".to_string()),
                sensitive: false,
                options: None,
            }],
            steps: vec![
                WorkflowStep {
                    id: "diff_sql".to_string(),
                    name: "提取待提交 SQL 变更".to_string(),
                    description: "执行 git diff -- '*.sql'".to_string(),
                    on_error: "continue".to_string(),
                    capture: Some("sql_diff".to_string()),
                    action: WorkflowStepAction::Shell {
                        command: "git diff -- '*.sql'".to_string(),
                        cwd: None,
                        timeout_secs: Some(15),
                    },
                },
                WorkflowStep {
                    id: "schema".to_string(),
                    name: "读取目标库表结构 (MCP)".to_string(),
                    description: "调用 db_schema_inspect".to_string(),
                    on_error: "continue".to_string(),
                    capture: Some("schema_summary".to_string()),
                    action: WorkflowStepAction::Mcp {
                        tool: "db_schema_inspect".to_string(),
                        args: json!({ "connectionId": "{{inputs.connectionId}}" }),
                    },
                },
                WorkflowStep {
                    id: "audit".to_string(),
                    name: "AI 评估锁表与回滚风险".to_string(),
                    description: "生成迁移审批清单".to_string(),
                    on_error: "abort".to_string(),
                    capture: None,
                    action: WorkflowStepAction::AgentPrompt {
                        prompt: "请审核以下 SQL 变更的锁表时长、在线 DDL 兼容性、索引影响与回滚方案：\n\n## Git SQL Diff\n{{sql_diff}}\n\n## 目标库 Schema\n{{schema_summary}}".to_string(),
                    },
                },
            ],
            created_at: ts,
            updated_at: ts,
        },
    ]
}

fn load_workspace_workflows(workspace_root: Option<&str>) -> Vec<WorkflowDef> {
    let Some(root) = workspace_root.map(str::trim).filter(|s| !s.is_empty()) else {
        return Vec::new();
    };
    let wf_dir = Path::new(root).join(".mateone").join("workflows");
    let Ok(canonical_dir) = fs::canonicalize(&wf_dir) else {
        return Vec::new();
    };
    let Ok(entries) = fs::read_dir(&canonical_dir) else {
        return Vec::new();
    };
    let mut loaded = Vec::new();
    for entry in entries.flatten().take(MAX_WORKSPACE_WORKFLOWS) {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        if !meta.is_file() || meta.len() > MAX_WORKFLOW_FILE_BYTES {
            continue;
        }
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        if let Ok(mut wf) = serde_json::from_str::<WorkflowDef>(&raw) {
            if let Ok(safe_id) = sanitize_workflow_id(&wf.id) {
                wf.id = safe_id;
                wf.source = "workspace".to_string();
                loaded.push(wf);
            }
        }
    }
    loaded
}

fn mcp_base_url() -> String {
    std::env::var("MATEONE_MCP_URL")
        .ok()
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "http://127.0.0.1:8084".to_string())
}

fn run_assert(
    vars: &BTreeMap<String, String>,
    var_name: &str,
    contains: Option<&str>,
    not_contains: Option<&str>,
    equals: Option<&str>,
) -> Result<String, String> {
    let actual = vars
        .get(var_name)
        .ok_or_else(|| format!("Assert variable '{var_name}' is not set"))?;
    if let Some(needle) = contains {
        let expected = interpolate_template(needle, vars);
        if !actual.contains(&expected) {
            return Err(format!("Expected '{var_name}' to contain '{expected}'"));
        }
    }
    if let Some(needle) = not_contains {
        let forbidden = interpolate_template(needle, vars);
        if actual.contains(&forbidden) {
            return Err(format!("Expected '{var_name}' NOT to contain '{forbidden}'"));
        }
    }
    if let Some(target) = equals {
        let expected = interpolate_template(target, vars);
        if actual.trim() != expected.trim() {
            return Err(format!(
                "Expected '{var_name}' to equal '{expected}', got '{}'",
                truncate_str(actual.trim(), 120)
            ));
        }
    }
    Ok(format!("Assertion passed for '{var_name}'"))
}

impl WorkflowEngineStore {
    pub fn open_at(path: PathBuf) -> Self {
        let state = fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<PersistedWorkflowState>(&raw).ok())
            .unwrap_or_default();
        Self {
            path,
            state: RwLock::new(state),
        }
    }

    fn persist_locked(&self, state: &PersistedWorkflowState) -> Result<(), String> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("create workflow dir: {e}"))?;
        }
        let json = serde_json::to_string_pretty(state)
            .map_err(|e| format!("serialize workflows: {e}"))?;
        let tmp = self.path.with_extension("json.tmp");
        fs::write(&tmp, json).map_err(|e| format!("write workflow temp file: {e}"))?;
        fs::rename(&tmp, &self.path).map_err(|e| format!("commit workflows file: {e}"))?;
        Ok(())
    }

    pub fn list_workflows(
        &self,
        workspace_root: Option<&str>,
        app_id: Option<&str>,
        plugin_id: Option<&str>,
    ) -> Vec<WorkflowDef> {
        let mut by_id: BTreeMap<String, WorkflowDef> = BTreeMap::new();
        for wf in builtin_workflows() {
            by_id.insert(wf.id.clone(), wf);
        }
        for wf in self.state.read().workflows.iter().cloned() {
            by_id.insert(wf.id.clone(), wf);
        }
        for wf in load_workspace_workflows(workspace_root) {
            by_id.insert(wf.id.clone(), wf);
        }
        let app_filter = app_id.map(str::trim).filter(|s| !s.is_empty());
        let plugin_filter = plugin_id.map(str::trim).filter(|s| !s.is_empty());
        let mut list: Vec<WorkflowDef> = by_id
            .into_values()
            .filter(|wf| match (app_filter, plugin_filter) {
                (Some(a), Some(p)) => {
                    wf.app_ids.iter().any(|x| x == a) || wf.plugin_ids.iter().any(|x| x == p)
                }
                (Some(a), None) => wf.app_ids.iter().any(|x| x == a),
                (None, Some(p)) => wf.plugin_ids.iter().any(|x| x == p),
                (None, None) => true,
            })
            .collect();
        list.sort_by(|a, b| {
            let rank = |s: &str| match s {
                "workspace" => 0,
                "user" => 1,
                _ => 2,
            };
            rank(&a.source)
                .cmp(&rank(&b.source))
                .then_with(|| a.name.cmp(&b.name))
        });
        list
    }

    pub fn find_workflow(&self, id: &str, workspace_root: Option<&str>) -> Option<WorkflowDef> {
        self.list_workflows(workspace_root, None, None)
            .into_iter()
            .find(|wf| wf.id == id)
    }

    pub fn save_workflow(
        &self,
        mut wf: WorkflowDef,
        save_to_workspace: bool,
        workspace_root: Option<&str>,
    ) -> Result<WorkflowDef, String> {
        let safe_id = if wf.id.trim().is_empty() {
            format!("wf-{}", &Uuid::new_v4().simple().to_string()[..8])
        } else {
            sanitize_workflow_id(&wf.id)?
        };
        if wf.name.trim().is_empty() {
            return Err("Workflow name is required".to_string());
        }
        if wf.steps.is_empty() {
            return Err("Workflow must contain at least one step".to_string());
        }
        let now = Utc::now().timestamp_millis();
        wf.id = safe_id.clone();
        wf.name = wf.name.trim().to_string();
        wf.updated_at = now;
        if wf.created_at == 0 {
            wf.created_at = now;
        }

        if save_to_workspace {
            let root = workspace_root
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "workspaceRoot is required to save workspace workflow".to_string())?;
            let canonical_root = fs::canonicalize(Path::new(root))
                .map_err(|e| format!("invalid workspace root: {e}"))?;
            let dir = canonical_root.join(".mateone").join("workflows");
            fs::create_dir_all(&dir).map_err(|e| format!("create .mateone/workflows: {e}"))?;
            wf.source = "workspace".to_string();
            let file_path = dir.join(format!("{safe_id}.json"));
            let json = serde_json::to_string_pretty(&wf)
                .map_err(|e| format!("serialize workflow: {e}"))?;
            fs::write(&file_path, json).map_err(|e| format!("write workflow file: {e}"))?;
            return Ok(wf);
        }

        wf.source = "user".to_string();
        let mut guard = self.state.write();
        guard.workflows.retain(|existing| existing.id != wf.id);
        guard.workflows.insert(0, wf.clone());
        self.persist_locked(&guard)?;
        Ok(wf)
    }

    pub fn delete_workflow(
        &self,
        id: &str,
        workspace_root: Option<&str>,
    ) -> Result<bool, String> {
        let safe_id = sanitize_workflow_id(id)?;
        let mut removed = false;
        {
            let mut guard = self.state.write();
            let prev = guard.workflows.len();
            guard.workflows.retain(|wf| wf.id != safe_id);
            if guard.workflows.len() != prev {
                removed = true;
                self.persist_locked(&guard)?;
            }
        }
        if let Some(root) = workspace_root.map(str::trim).filter(|s| !s.is_empty()) {
            let candidate = Path::new(root)
                .join(".mateone")
                .join("workflows")
                .join(format!("{safe_id}.json"));
            if candidate.is_file() && fs::remove_file(&candidate).is_ok() {
                removed = true;
            }
        }
        Ok(removed)
    }

    pub fn list_runs(&self, workflow_id: &str) -> Vec<WorkflowRunRecord> {
        self.state
            .read()
            .runs
            .iter()
            .filter(|r| r.workflow_id == workflow_id)
            .cloned()
            .map(|r| self.redact_run(r))
            .collect()
    }

    pub fn get_run(&self, run_id: &str) -> Option<WorkflowRunRecord> {
        self.state
            .read()
            .runs
            .iter()
            .find(|r| r.id == run_id)
            .cloned()
    }

    pub fn redact_run(&self, mut run: WorkflowRunRecord) -> WorkflowRunRecord {
        let secret_keys: Vec<String> = run
            .inputs_masked
            .iter()
            .filter(|(_, v)| v.as_str() == "***")
            .map(|(k, _)| k.clone())
            .collect();
        let secrets: Vec<String> = secret_keys
            .iter()
            .filter_map(|k| run.variables.get(k).cloned())
            .filter(|v| !v.is_empty())
            .collect();
        for key in &secret_keys {
            if run.variables.contains_key(key) {
                run.variables.insert(key.clone(), "***".to_string());
            }
            let prefixed = format!("inputs.{key}");
            if run.variables.contains_key(&prefixed) {
                run.variables.insert(prefixed, "***".to_string());
            }
        }
        if !secrets.is_empty() {
            for (_, val) in run.variables.iter_mut() {
                *val = redact_secrets(val, &secrets);
            }
            for step in &mut run.steps {
                if let Some(out) = step.output.as_mut() {
                    *out = redact_secrets(out, &secrets);
                }
                if let Some(err) = step.error.as_mut() {
                    *err = redact_secrets(err, &secrets);
                }
                if let Some(hp) = step.handoff_prompt.as_mut() {
                    *hp = redact_secrets(hp, &secrets);
                }
            }
        }
        run
    }

    fn save_run(&self, run: &WorkflowRunRecord) -> Result<(), String> {
        let mut guard = self.state.write();
        guard.runs.retain(|r| r.id != run.id);
        guard.runs.insert(0, run.clone());
        guard.runs.truncate(MAX_RUN_HISTORY);
        self.persist_locked(&guard)
    }

    pub async fn start_run(
        &self,
        http: &reqwest::Client,
        workflow_id: &str,
        workspace_root: &str,
        inputs: Value,
        dry_run: bool,
    ) -> Result<WorkflowRunRecord, String> {
        let effective_root = {
            let trimmed = workspace_root.trim();
            if trimmed.is_empty() || trimmed == "." {
                std::env::current_dir()
                    .map(|p| p.to_string_lossy().into_owned())
                    .unwrap_or_else(|_| ".".to_string())
            } else {
                trimmed.to_string()
            }
        };
        let wf = self
            .find_workflow(workflow_id, Some(&effective_root))
            .ok_or_else(|| format!("Workflow not found: {workflow_id}"))?;
        let (vars, inputs_masked, secrets) =
            validate_and_resolve_inputs(&wf.inputs, &inputs, &effective_root)?;

        let traces: Vec<WorkflowStepTrace> = wf
            .steps
            .iter()
            .map(|s| WorkflowStepTrace {
                step_id: s.id.clone(),
                step_name: s.name.clone(),
                kind: s.action.kind_name().to_string(),
                status: "pending".to_string(),
                duration_ms: 0,
                output: None,
                error: None,
                captured_var: s.capture.clone(),
                approval_message: None,
                handoff_prompt: None,
            })
            .collect();

        let now = Utc::now().timestamp_millis();
        let mut run = WorkflowRunRecord {
            id: format!("wfrun_{}", &Uuid::new_v4().simple().to_string()[..12]),
            workflow_id: wf.id.clone(),
            workflow_name: wf.name.clone(),
            workspace_root: effective_root,
            status: "running".to_string(),
            dry_run,
            inputs_masked,
            variables: vars,
            steps: traces,
            next_step_index: 0,
            started_at: now,
            finished_at: None,
        };

        self.execute_from(&wf, &mut run, &secrets, http).await;
        let _ = self.save_run(&run);
        Ok(run)
    }

    pub async fn resolve_approval(
        &self,
        http: &reqwest::Client,
        run_id: &str,
        approved: bool,
        note: Option<String>,
    ) -> Result<WorkflowRunRecord, String> {
        let mut run = self
            .get_run(run_id)
            .ok_or_else(|| format!("Workflow run not found: {run_id}"))?;
        if run.status != "waiting_approval" {
            return Err(format!("Run is not waiting for approval: {}", run.status));
        }
        let wf = self
            .find_workflow(&run.workflow_id, Some(&run.workspace_root))
            .ok_or_else(|| format!("Workflow not found: {}", run.workflow_id))?;

        let gate_idx = run.next_step_index;
        if let Some(trace) = run.steps.get_mut(gate_idx) {
            if approved {
                trace.status = "completed".to_string();
                trace.output = Some(note.unwrap_or_else(|| "Approved".to_string()));
            } else {
                trace.status = "failed".to_string();
                trace.error = Some(note.unwrap_or_else(|| "Rejected by user".to_string()));
            }
        }

        if !approved {
            run.status = "rejected".to_string();
            run.finished_at = Some(Utc::now().timestamp_millis());
            let _ = self.save_run(&run);
            return Ok(run);
        }

        run.next_step_index = gate_idx + 1;
        run.status = "running".to_string();
        self.execute_from(&wf, &mut run, &[], http).await;
        let _ = self.save_run(&run);
        Ok(run)
    }

    async fn execute_from(
        &self,
        wf: &WorkflowDef,
        run: &mut WorkflowRunRecord,
        secrets: &[String],
        http: &reqwest::Client,
    ) {
        while run.next_step_index < wf.steps.len() {
            let idx = run.next_step_index;
            let step = &wf.steps[idx];
            if let Some(t) = run.steps.get_mut(idx) {
                t.status = "running".to_string();
            }

            if run.dry_run {
                let preview = match &step.action {
                    WorkflowStepAction::Shell { command, .. } => {
                        format!("[dry-run] shell: {}", interpolate_template(command, &run.variables))
                    }
                    WorkflowStepAction::Mcp { tool, args } => {
                        format!(
                            "[dry-run] mcp {tool} {}",
                            interpolate_json_value(args, &run.variables)
                        )
                    }
                    WorkflowStepAction::Assert { var, .. } => format!("[dry-run] assert {var}"),
                    WorkflowStepAction::Approval { message, .. } => {
                        format!("[dry-run] gate: {}", interpolate_template(message, &run.variables))
                    }
                    WorkflowStepAction::Sleep { seconds } => format!("[dry-run] sleep {seconds}s"),
                    WorkflowStepAction::AgentPrompt { prompt } => {
                        format!("[dry-run] handoff: {}", interpolate_template(prompt, &run.variables))
                    }
                };
                if let Some(t) = run.steps.get_mut(idx) {
                    t.status = "completed".to_string();
                    t.output = Some(redact_secrets(&preview, secrets));
                }
                run.next_step_index += 1;
                continue;
            }

            let started = Instant::now();
            match &step.action {
                WorkflowStepAction::Shell {
                    command,
                    cwd,
                    timeout_secs,
                } => {
                    let rendered_cmd = interpolate_template(command, &run.variables);
                    let target_cwd = cwd
                        .as_deref()
                        .filter(|s| !s.trim().is_empty())
                        .map(|s| interpolate_template(s, &run.variables))
                        .unwrap_or_else(|| run.workspace_root.clone());
                    let res = run_workspace_command(
                        &target_cwd,
                        &rendered_cmd,
                        timeout_secs.unwrap_or(15),
                    )
                    .await;
                    let duration_ms = started.elapsed().as_millis() as u64;
                    let combined = if res.stderr.trim().is_empty() {
                        res.stdout.clone()
                    } else if res.stdout.trim().is_empty() {
                        res.stderr.clone()
                    } else {
                        format!("{}\n{}", res.stdout.trim_end(), res.stderr.trim_end())
                    };
                    let safe_out = truncate_str(&redact_secrets(&combined, secrets), MAX_OUTPUT_CHARS);
                    if res.blocked || res.exit_code != 0 {
                        let err_msg = res
                            .blocked_reason
                            .unwrap_or_else(|| format!("Exit code {}", res.exit_code));
                        if let Some(t) = run.steps.get_mut(idx) {
                            t.duration_ms = duration_ms;
                            t.status = "failed".to_string();
                            t.output = Some(safe_out);
                            t.error = Some(redact_secrets(&err_msg, secrets));
                        }
                        if step.on_error != "continue" {
                            run.status = "failed".to_string();
                            run.finished_at = Some(Utc::now().timestamp_millis());
                            return;
                        }
                    } else {
                        if let Some(cap) = step.capture.as_deref().filter(|s| !s.trim().is_empty()) {
                            run.variables.insert(cap.trim().to_string(), safe_out.clone());
                        }
                        if let Some(t) = run.steps.get_mut(idx) {
                            t.duration_ms = duration_ms;
                            t.status = "completed".to_string();
                            t.output = Some(safe_out);
                        }
                    }
                }
                WorkflowStepAction::Mcp { tool, args } => {
                    let rendered_args = interpolate_json_value(args, &run.variables);
                    let url = format!("{}/v1/tools/call", mcp_base_url());
                    let mut req_builder = http
                        .post(&url)
                        .timeout(Duration::from_secs(15))
                        .json(&json!({ "name": tool, "arguments": rendered_args }));
                    if let Some(token) = mateone_core::http_security::configured_local_token() {
                        req_builder = req_builder
                            .header("Authorization", format!("Bearer {token}"))
                            .header("X-MateOne-Local-Token", token);
                    }
                    let resp = req_builder.send().await;
                    let duration_ms = started.elapsed().as_millis() as u64;
                    match resp {
                        Ok(r) if r.status().is_success() => {
                            let body = r.text().await.unwrap_or_default();
                            let safe_out = truncate_str(&redact_secrets(&body, secrets), MAX_OUTPUT_CHARS);
                            if let Some(mcp_err) = extract_mcp_tool_error(&body) {
                                if let Some(t) = run.steps.get_mut(idx) {
                                    t.duration_ms = duration_ms;
                                    t.status = "failed".to_string();
                                    t.output = Some(safe_out);
                                    t.error = Some(redact_secrets(
                                        &format!("MCP {tool} error: {}", truncate_str(&mcp_err, 300)),
                                        secrets,
                                    ));
                                }
                                if step.on_error != "continue" {
                                    run.status = "failed".to_string();
                                    run.finished_at = Some(Utc::now().timestamp_millis());
                                    return;
                                }
                            } else {
                                if let Some(cap) = step.capture.as_deref().filter(|s| !s.trim().is_empty()) {
                                    run.variables.insert(cap.trim().to_string(), safe_out.clone());
                                }
                                if let Some(t) = run.steps.get_mut(idx) {
                                    t.duration_ms = duration_ms;
                                    t.status = "completed".to_string();
                                    t.output = Some(safe_out);
                                }
                            }
                        }
                        Ok(r) => {
                            let status = r.status();
                            let body = r.text().await.unwrap_or_default();
                            if let Some(t) = run.steps.get_mut(idx) {
                                t.duration_ms = duration_ms;
                                t.status = "failed".to_string();
                                t.error = Some(redact_secrets(
                                    &format!("MCP {tool} failed (HTTP {status}): {}", truncate_str(&body, 300)),
                                    secrets,
                                ));
                            }
                            if step.on_error != "continue" {
                                run.status = "failed".to_string();
                                run.finished_at = Some(Utc::now().timestamp_millis());
                                return;
                            }
                        }
                        Err(e) => {
                            if let Some(t) = run.steps.get_mut(idx) {
                                t.duration_ms = duration_ms;
                                t.status = "failed".to_string();
                                t.error = Some(redact_secrets(
                                    &format!("MCP gateway unreachable for '{tool}': {e}"),
                                    secrets,
                                ));
                            }
                            if step.on_error != "continue" {
                                run.status = "failed".to_string();
                                run.finished_at = Some(Utc::now().timestamp_millis());
                                return;
                            }
                        }
                    }
                }
                WorkflowStepAction::Assert {
                    var,
                    contains,
                    not_contains,
                    equals,
                } => {
                    let duration_ms = started.elapsed().as_millis() as u64;
                    match run_assert(
                        &run.variables,
                        var,
                        contains.as_deref(),
                        not_contains.as_deref(),
                        equals.as_deref(),
                    ) {
                        Ok(msg) => {
                            if let Some(t) = run.steps.get_mut(idx) {
                                t.duration_ms = duration_ms;
                                t.status = "completed".to_string();
                                t.output = Some(msg);
                            }
                        }
                        Err(err) => {
                            if let Some(t) = run.steps.get_mut(idx) {
                                t.duration_ms = duration_ms;
                                t.status = "failed".to_string();
                                t.error = Some(redact_secrets(&err, secrets));
                            }
                            if step.on_error != "continue" {
                                run.status = "failed".to_string();
                                run.finished_at = Some(Utc::now().timestamp_millis());
                                return;
                            }
                        }
                    }
                }
                WorkflowStepAction::Approval {
                    message,
                    preview_var,
                } => {
                    let preview = preview_var
                        .as_deref()
                        .and_then(|k| run.variables.get(k))
                        .map(|v| truncate_str(&redact_secrets(v, secrets), 2000));
                    if let Some(t) = run.steps.get_mut(idx) {
                        t.status = "waiting_approval".to_string();
                        t.approval_message = Some(redact_secrets(
                            &interpolate_template(message, &run.variables),
                            secrets,
                        ));
                        t.output = preview;
                    }
                    run.status = "waiting_approval".to_string();
                    return;
                }
                WorkflowStepAction::Sleep { seconds } => {
                    let clamped = seconds.clamp(0.05, 30.0);
                    tokio::time::sleep(Duration::from_secs_f64(clamped)).await;
                    if let Some(t) = run.steps.get_mut(idx) {
                        t.duration_ms = started.elapsed().as_millis() as u64;
                        t.status = "completed".to_string();
                        t.output = Some(format!("Slept {clamped:.2}s"));
                    }
                }
                WorkflowStepAction::AgentPrompt { prompt } => {
                    let rendered = redact_secrets(&interpolate_template(prompt, &run.variables), secrets);
                    if let Some(t) = run.steps.get_mut(idx) {
                        t.status = "handoff".to_string();
                        t.handoff_prompt = Some(rendered.clone());
                        t.output = Some(rendered);
                    }
                    run.status = "handoff".to_string();
                    run.finished_at = Some(Utc::now().timestamp_millis());
                    return;
                }
            }
            run.next_step_index += 1;
        }
        run.status = "completed".to_string();
        run.finished_at = Some(Utc::now().timestamp_millis());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "mateone-wf-test-{}-{}",
            label,
            Uuid::new_v4().simple()
        ));
        let _ = fs::create_dir_all(&dir);
        dir
    }

    #[test]
    fn validates_inputs_interpolates_templates_and_masks_secrets() {
        let specs = vec![
            WorkflowInputSpec {
                name: "env".to_string(),
                kind: WorkflowInputKind::Enum,
                required: true,
                default: None,
                description: None,
                sensitive: false,
                options: Some(vec!["dev".to_string(), "prod".to_string()]),
            },
            WorkflowInputSpec {
                name: "apiKey".to_string(),
                kind: WorkflowInputKind::String,
                required: true,
                default: None,
                description: None,
                sensitive: true,
                options: None,
            },
        ];

        assert!(validate_and_resolve_inputs(&specs, &json!({ "env": "staging", "apiKey": "k" }), "/repo").is_err());
        let (vars, masked, secrets) =
            validate_and_resolve_inputs(&specs, &json!({ "env": "dev", "apiKey": "secret_99" }), "/repo")
                .expect("valid inputs");
        assert_eq!(masked.get("apiKey").map(String::as_str), Some("***"));
        assert_eq!(secrets, vec!["secret_99".to_string()]);
        assert_eq!(
            interpolate_template("deploy {{inputs.env}} at {{workspace}}", &vars),
            "deploy dev at /repo"
        );
        assert_eq!(redact_secrets("token=secret_99", &secrets), "token=[REDACTED]");
    }

    #[test]
    fn sanitizes_workflow_ids_against_path_traversal() {
        assert_eq!(sanitize_workflow_id("My_WF-1").unwrap(), "my_wf-1");
        assert_eq!(sanitize_workflow_id("../evil").unwrap(), "evil");
        assert!(sanitize_workflow_id("///").is_err());
    }

    #[tokio::test]
    async fn executes_shell_capture_assert_approval_and_dry_run() {
        let dir = temp_dir("exec");
        let store = WorkflowEngineStore::open_at(dir.join("workflows.json"));
        let http = reqwest::Client::new();

        let wf = WorkflowDef {
            id: "test-shell-gate".to_string(),
            name: "Shell Gate".to_string(),
            description: "Test".to_string(),
            source: "user".to_string(),
            app_ids: vec!["full-stack-dev".to_string()],
            plugin_ids: vec!["mateone-projects".to_string()],
            inputs: vec![],
            steps: vec![
                WorkflowStep {
                    id: "s1".to_string(),
                    name: "Echo".to_string(),
                    description: String::new(),
                    on_error: "abort".to_string(),
                    capture: Some("msg".to_string()),
                    action: WorkflowStepAction::Shell {
                        command: "echo mateone-ok".to_string(),
                        cwd: None,
                        timeout_secs: Some(5),
                    },
                },
                WorkflowStep {
                    id: "s2".to_string(),
                    name: "Assert".to_string(),
                    description: String::new(),
                    on_error: "abort".to_string(),
                    capture: None,
                    action: WorkflowStepAction::Assert {
                        var: "msg".to_string(),
                        contains: Some("mateone-ok".to_string()),
                        not_contains: None,
                        equals: None,
                    },
                },
                WorkflowStep {
                    id: "s3".to_string(),
                    name: "Gate".to_string(),
                    description: String::new(),
                    on_error: "abort".to_string(),
                    capture: None,
                    action: WorkflowStepAction::Approval {
                        message: "Proceed?".to_string(),
                        preview_var: Some("msg".to_string()),
                    },
                },
            ],
            created_at: 0,
            updated_at: 0,
        };

        let saved = store.save_workflow(wf, true, dir.to_str()).expect("save workspace wf");
        assert_eq!(saved.source, "workspace");
        assert!(dir.join(".mateone/workflows/test-shell-gate.json").is_file());

        // Dry run completes without waiting at approval gate
        let dry = store
            .start_run(&http, "test-shell-gate", dir.to_str().unwrap(), json!({}), true)
            .await
            .expect("dry run");
        assert_eq!(dry.status, "completed");

        // Real run pauses at approval gate, then completes after approval
        let paused = store
            .start_run(&http, "test-shell-gate", dir.to_str().unwrap(), json!({}), false)
            .await
            .expect("real run");
        assert_eq!(paused.status, "waiting_approval");
        assert_eq!(paused.steps[0].status, "completed");
        assert_eq!(paused.steps[1].status, "completed");
        assert_eq!(paused.steps[2].status, "waiting_approval");

        let done = store
            .resolve_approval(&http, &paused.id, true, Some("LGTM".to_string()))
            .await
            .expect("approve");
        assert_eq!(done.status, "completed");
        assert_eq!(done.steps[2].status, "completed");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn detects_mcp_is_error_payload_on_http_200() {
        let ok_body = r#"{"isError":false,"content":[{"type":"text","text":"ok"}]}"#;
        assert!(extract_mcp_tool_error(ok_body).is_none());

        let err_camel = r#"{"isError":true,"content":[{"type":"text","text":"host unreachable"}]}"#;
        assert_eq!(extract_mcp_tool_error(err_camel).as_deref(), Some("host unreachable"));

        let err_snake = r#"{"is_error":true,"content":[{"type":"text","text":"bad SQL"}]}"#;
        assert_eq!(extract_mcp_tool_error(err_snake).as_deref(), Some("bad SQL"));
    }
}
