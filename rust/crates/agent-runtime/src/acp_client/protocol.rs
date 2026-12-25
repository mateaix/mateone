use mateone_collections::FxHashMap;
use serde_json::Value;

use crate::cli_adapter::{
    preview_json, CliStreamEvent, TOOL_INPUT_PREVIEW_MAX_CHARS, TOOL_OUTPUT_PREVIEW_MAX_CHARS,
};
use crate::permission_gate::{PermissionDecision, PermissionOption};

pub(crate) fn extract_acp_permission_options(params: &Value) -> Vec<PermissionOption> {
    params
        .get("options")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|opt| {
                    let option_id = opt.get("optionId").and_then(Value::as_str)?.trim();
                    if option_id.is_empty() {
                        return None;
                    }
                    let kind = opt
                        .get("kind")
                        .and_then(Value::as_str)
                        .unwrap_or("allow_once")
                        .to_string();
                    let label = opt
                        .get("name")
                        .or_else(|| opt.get("label"))
                        .and_then(Value::as_str)
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or(option_id)
                        .to_string();
                    Some(PermissionOption {
                        option_id: option_id.to_string(),
                        label,
                        kind,
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

pub(crate) fn select_acp_option_for_decision(
    params: &Value,
    decision: PermissionDecision,
    explicit_option_id: Option<&str>,
) -> String {
    if let Some(opt_id) = explicit_option_id.map(str::trim).filter(|s| !s.is_empty()) {
        return opt_id.to_string();
    }
    match decision {
        PermissionDecision::Reject => select_permission_option(params, "plan"),
        PermissionDecision::AllowSession => select_permission_option(params, "bypassPermissions"),
        PermissionDecision::AllowOnce => select_permission_option(params, "default"),
    }
}

pub(crate) fn select_permission_option(params: &Value, perm_mode: &str) -> String {
    let options = params
        .get("options")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[]);

    let find_by_kind = |targets: &[&str]| -> Option<String> {
        for kind in targets {
            for opt in options {
                if opt.get("kind").and_then(Value::as_str) == Some(*kind) {
                    if let Some(id) = opt.get("optionId").and_then(Value::as_str) {
                        if !id.is_empty() {
                            return Some(id.to_string());
                        }
                    }
                }
            }
        }
        None
    };

    let first_id = options
        .iter()
        .find_map(|o| o.get("optionId").and_then(Value::as_str))
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    match perm_mode {
        "plan" => find_by_kind(&["reject_once", "reject_always"])
            .or_else(|| {
                options.iter().find_map(|o| {
                    let id = o.get("optionId").and_then(Value::as_str)?;
                    id.contains("reject").then(|| id.to_string())
                })
            })
            .unwrap_or_else(|| "reject".to_string()),
        "bypassPermissions" => find_by_kind(&["allow_always", "allow_once"])
            .or(first_id)
            .unwrap_or_else(|| "approve_once".to_string()),
        _ => find_by_kind(&["allow_once", "allow_always"])
            .or(first_id)
            .unwrap_or_else(|| "approve_once".to_string()),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ResolvedModeAction {
    SetConfigOption(String),
    SetMode(String),
}

pub(crate) fn resolve_acp_mode_action(
    session_val: &Value,
    perm_mode: &str,
) -> Option<ResolvedModeAction> {
    let preferred_candidates: &[&str] = match perm_mode {
        "plan" => &["plan"],
        "acceptEdits" => &["autoEdit", "auto_edit", "auto"],
        "bypassPermissions" => &["yolo", "auto"],
        _ => return None,
    };

    if let Some(configs) = session_val.get("configOptions").and_then(Value::as_array) {
        for cfg in configs {
            if cfg.get("id").and_then(Value::as_str) == Some("mode") {
                if let Some(opts) = cfg.get("options").and_then(Value::as_array) {
                    for cand in preferred_candidates {
                        if opts.iter().any(|o| o.get("value").and_then(Value::as_str) == Some(*cand))
                        {
                            return Some(ResolvedModeAction::SetConfigOption((*cand).to_string()));
                        }
                    }
                }
            }
        }
    }

    if let Some(modes) = session_val
        .pointer("/modes/availableModes")
        .and_then(Value::as_array)
    {
        for cand in preferred_candidates {
            if modes.iter().any(|m| m.get("id").and_then(Value::as_str) == Some(*cand)) {
                return Some(ResolvedModeAction::SetMode((*cand).to_string()));
            }
        }
    }

    None
}

pub(super) enum ModelConfigAction {
    SetConfigOption(String),
    SetModel(String),
}

fn model_id_matches(candidate: &str, requested: &str) -> bool {
    let cand = candidate.trim();
    let req = requested.trim();
    if cand.is_empty() || req.is_empty() {
        return false;
    }
    if cand.eq_ignore_ascii_case(req) {
        return true;
    }
    let cand_bare = cand.rsplit('/').next().unwrap_or(cand);
    let req_bare = req.rsplit('/').next().unwrap_or(req);
    !cand_bare.is_empty() && cand_bare.eq_ignore_ascii_case(req_bare)
}

pub(super) fn find_model_config_action(
    session_val: &Value,
    requested_model: &str,
) -> Option<ModelConfigAction> {
    if let Some(configs) = session_val.get("configOptions").and_then(Value::as_array) {
        for cfg in configs {
            if cfg.get("id").and_then(Value::as_str) == Some("model") {
                if let Some(opts) = cfg.get("options").and_then(Value::as_array) {
                    for opt in opts {
                        let value = opt.get("value").and_then(Value::as_str).unwrap_or("");
                        let name = opt.get("name").and_then(Value::as_str).unwrap_or("");
                        if !value.is_empty()
                            && (model_id_matches(value, requested_model)
                                || model_id_matches(name, requested_model))
                        {
                            return Some(ModelConfigAction::SetConfigOption(value.to_string()));
                        }
                    }
                }
            }
        }
    }

    if let Some(models) = session_val
        .pointer("/models/availableModels")
        .and_then(Value::as_array)
    {
        for m in models {
            let id = m.get("modelId").and_then(Value::as_str).unwrap_or("");
            let name = m.get("name").and_then(Value::as_str).unwrap_or("");
            if !id.is_empty()
                && (model_id_matches(id, requested_model) || model_id_matches(name, requested_model))
            {
                return Some(ModelConfigAction::SetModel(id.to_string()));
            }
        }
    }

    None
}

pub fn extract_acp_current_model(val: &Value) -> Option<String> {
    if let Some(s) = val.pointer("/models/currentModelId").and_then(Value::as_str) {
        let trimmed = s.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    if let Some(configs) = val.get("configOptions").and_then(Value::as_array) {
        for cfg in configs {
            if cfg.get("id").and_then(Value::as_str) == Some("model") {
                if let Some(v) = cfg.get("currentValue").and_then(Value::as_str) {
                    let trimmed = v.trim();
                    if !trimmed.is_empty() {
                        return Some(trimmed.to_string());
                    }
                }
            }
        }
    }
    for ptr in ["/model", "/modelId"] {
        if let Some(s) = val.pointer(ptr).and_then(Value::as_str) {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

fn format_raw_value_preview(val: &Value, prefer_output: bool) -> String {
    if let Some(obj) = val.as_object() {
        for key in [
            "command",
            "path",
            "file_path",
            "pattern",
            "query",
            "url",
            "description",
            "title",
            "task",
            "summary",
            "prompt",
            "output",
            "stdout",
            "stderr",
        ] {
            if let Some(s) = obj.get(key).and_then(Value::as_str) {
                let trimmed = s.trim();
                if !trimmed.is_empty() {
                    return preview_json(
                        &Value::String(trimmed.to_string()),
                        TOOL_OUTPUT_PREVIEW_MAX_CHARS,
                    );
                }
            }
        }
        if let Some(s) = val.pointer("/metadata/output").and_then(Value::as_str) {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return preview_json(
                    &Value::String(trimmed.to_string()),
                    TOOL_OUTPUT_PREVIEW_MAX_CHARS,
                );
            }
        }
        if !prefer_output {
            return String::new();
        }
    }
    if let Some(s) = val.as_str() {
        let trimmed = s.trim();
        if trimmed.is_empty() {
            return String::new();
        }
        if let Ok(parsed) = serde_json::from_str::<Value>(trimmed) {
            if parsed.is_object() {
                return format_raw_value_preview(&parsed, prefer_output);
            }
        }
        return preview_json(
            &Value::String(trimmed.to_string()),
            TOOL_OUTPUT_PREVIEW_MAX_CHARS,
        );
    }
    preview_json(val, TOOL_OUTPUT_PREVIEW_MAX_CHARS)
}

fn extract_acp_content_array(update: &Value, prefer_output: bool) -> String {
    let Some(items) = update.get("content").and_then(Value::as_array) else {
        return String::new();
    };
    let mut parts: Vec<String> = Vec::new();
    for item in items {
        let txt = item
            .get("content")
            .and_then(|c| c.get("text"))
            .and_then(Value::as_str)
            .or_else(|| item.get("text").and_then(Value::as_str));
        if let Some(t) = txt {
            let trimmed = t.trim();
            if !trimmed.is_empty() {
                parts.push(trimmed.to_string());
            }
        }
    }
    if parts.is_empty() {
        String::new()
    } else {
        format_raw_value_preview(&Value::String(parts.join("\n")), prefer_output)
    }
}

fn extract_acp_locations_preview(update: &Value) -> String {
    let Some(locs) = update.get("locations").and_then(Value::as_array) else {
        return String::new();
    };
    let paths: Vec<&str> = locs
        .iter()
        .filter_map(|l| l.get("path").and_then(Value::as_str))
        .filter(|s| !s.is_empty())
        .take(3)
        .collect();
    if paths.is_empty() {
        String::new()
    } else {
        preview_json(&Value::String(paths.join(", ")), TOOL_INPUT_PREVIEW_MAX_CHARS)
    }
}

pub(crate) fn extract_acp_content_preview(update: &Value, prefer_output: bool) -> String {
    let primary = if prefer_output {
        update.get("rawOutput")
    } else {
        update.get("rawInput")
    };
    if let Some(val) = primary {
        if !val.is_null() {
            let p = format_raw_value_preview(val, prefer_output);
            if !p.is_empty() {
                return p;
            }
        }
    }
    let content_preview = extract_acp_content_array(update, prefer_output);
    if !content_preview.is_empty() {
        return content_preview;
    }
    if !prefer_output {
        return extract_acp_locations_preview(update);
    }
    String::new()
}

#[derive(Debug, Default)]
pub struct AcpTurnTrackState {
    pub external_session_id: Option<String>,
    pub tool_names: FxHashMap<String, String>,
    pub tool_last_emitted: FxHashMap<String, (String, String)>,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub resolved_model: Option<String>,
}

fn dedupe_tool_input_preview(tool_name: &str, preview: String) -> String {
    let p_trimmed = preview.trim();
    if p_trimmed.is_empty() {
        return String::new();
    }
    if tool_name
        .to_lowercase()
        .contains(&p_trimmed.to_lowercase())
    {
        return String::new();
    }
    preview
}

pub fn translate_acp_session_update(
    params: &Value,
    state: &mut AcpTurnTrackState,
) -> Vec<CliStreamEvent> {
    let mut out = Vec::new();
    if let Some(sid) = params.get("sessionId").and_then(Value::as_str) {
        if !sid.is_empty() {
            state.external_session_id = Some(sid.to_string());
        }
    }

    let Some(update) = params.get("update") else {
        return out;
    };
    let kind = update
        .get("sessionUpdate")
        .and_then(Value::as_str)
        .unwrap_or("");

    match kind {
        "agent_thought_chunk" => {
            if let Some(text) = update
                .get("content")
                .and_then(|c| c.get("text"))
                .and_then(Value::as_str)
            {
                if !text.is_empty() {
                    out.push(CliStreamEvent::Thinking {
                        delta: text.to_string(),
                    });
                }
            }
        }
        "agent_message_chunk" => {
            if let Some(text) = update
                .get("content")
                .and_then(|c| c.get("text"))
                .and_then(Value::as_str)
            {
                if !text.is_empty() {
                    out.push(CliStreamEvent::Delta {
                        delta: text.to_string(),
                    });
                }
            }
        }
        "tool_call" => {
            let id = update
                .get("toolCallId")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .unwrap_or("acp_tool")
                .to_string();
            let title = update
                .get("title")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("tool")
                .to_string();
            state.tool_names.insert(id.clone(), title.clone());
            let input_preview =
                dedupe_tool_input_preview(&title, extract_acp_content_preview(update, false));
            state
                .tool_last_emitted
                .insert(id.clone(), (title.clone(), input_preview.clone()));
            out.push(CliStreamEvent::ToolCall {
                tool_call_id: id,
                tool_name: title,
                input_preview,
            });
        }
        "tool_call_update" => {
            let id = update
                .get("toolCallId")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .unwrap_or("acp_tool")
                .to_string();
            let raw_title = update
                .get("title")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            if let Some(ref t) = raw_title {
                state.tool_names.insert(id.clone(), t.clone());
            }
            let tool_name = state
                .tool_names
                .get(&id)
                .cloned()
                .unwrap_or_else(|| "tool".to_string());
            let status = update
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or("");
            if status == "completed" || status == "failed" {
                state.tool_last_emitted.remove(&id);
                let output_preview = extract_acp_content_preview(update, true);
                out.push(CliStreamEvent::ToolResult {
                    tool_call_id: id,
                    tool_name,
                    output_preview,
                    is_error: status == "failed",
                });
            } else {
                let input_preview =
                    dedupe_tool_input_preview(&tool_name, extract_acp_content_preview(update, false));
                if raw_title.is_some() || !input_preview.is_empty() {
                    let sig = (tool_name.clone(), input_preview.clone());
                    if state.tool_last_emitted.get(&id) != Some(&sig) {
                        state.tool_last_emitted.insert(id.clone(), sig);
                        out.push(CliStreamEvent::ToolCall {
                            tool_call_id: id,
                            tool_name,
                            input_preview,
                        });
                    }
                }
            }
        }
        "plan" => {
            if let Some(entries) = update.get("entries").and_then(Value::as_array) {
                let items: Vec<String> = entries
                    .iter()
                    .enumerate()
                    .filter_map(|(idx, e)| {
                        let content = e
                            .get("content")
                            .and_then(Value::as_str)
                            .map(str::trim)
                            .filter(|s| !s.is_empty())?;
                        Some(format!("{}. {}", idx + 1, content))
                    })
                    .take(6)
                    .collect();
                if !items.is_empty() {
                    out.push(CliStreamEvent::Thinking {
                        delta: format!("\n[Plan] {}\n", items.join(" | ")),
                    });
                }
            }
        }
        "usage_update" => {
            let in_tok = update
                .get("inputTokens")
                .or_else(|| update.get("promptTokens"))
                .or_else(|| update.get("input_tokens"))
                .or_else(|| update.get("used"))
                .and_then(Value::as_u64);
            if let Some(it) = in_tok {
                if it > 0 && (state.input_tokens == 0 || update.get("inputTokens").is_some()) {
                    state.input_tokens = it;
                }
            }
            let out_tok = update
                .get("outputTokens")
                .or_else(|| update.get("completionTokens"))
                .or_else(|| update.get("output_tokens"))
                .and_then(Value::as_u64);
            if let Some(ot) = out_tok {
                if ot > 0 {
                    state.output_tokens = ot;
                }
            }
        }
        "available_commands_update"
        | "session_info_update"
        | "current_mode_update"
        | "config_option_update"
        | "current_model_update" => {
            if let Some(m) = extract_acp_current_model(update) {
                state.resolved_model = Some(m);
            }
        }
        _ => {}
    }

    out
}
