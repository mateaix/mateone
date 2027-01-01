use std::convert::Infallible;

use axum::response::sse::Event;
use serde_json::Value;

use super::command::{classify_cli_error, normalize_harness_kind};
use super::types::CliStreamEvent;

#[derive(Debug, Default)]
pub struct ParsedLineMeta {
    pub external_session_id: Option<String>,
    pub result_text: Option<String>,
    pub model: Option<String>,
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub is_partial_stream_delta: bool,
}

fn extract_line_model(val: &Value) -> Option<String> {
    for ptr in [
        "/model",
        "/message/model",
        "/event/message/model",
        "/turn/model",
        "/thread/model",
    ] {
        if let Some(s) = val.pointer(ptr).and_then(Value::as_str) {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    if let Some(map) = val.get("modelUsage").and_then(Value::as_object) {
        if let Some(k) = map.keys().find(|k| !k.trim().is_empty()) {
            return Some(k.trim().to_string());
        }
    }
    if let Some(map) = val.pointer("/stats/models").and_then(Value::as_object) {
        if let Some(k) = map.keys().find(|k| !k.trim().is_empty()) {
            return Some(k.trim().to_string());
        }
    }
    None
}

pub(crate) const TOOL_INPUT_PREVIEW_MAX_CHARS: usize = 2048;
pub(crate) const TOOL_OUTPUT_PREVIEW_MAX_CHARS: usize = 8192;

pub(crate) fn preview_json(val: &Value, max_len: usize) -> String {
    if val.is_null() {
        return String::new();
    }
    let raw = match val {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    };
    let collapsed = crate::exec::collapse_carriage_return_progress(&raw);
    let total_chars = collapsed.chars().count();
    if total_chars <= max_len {
        return collapsed;
    }
    if max_len < 48 {
        let truncated: String = collapsed.chars().take(max_len).collect();
        return format!("{truncated}...");
    }
    let marker_reserve = 28usize;
    let body_budget = max_len.saturating_sub(marker_reserve);
    let head_chars = body_budget / 3;
    let tail_chars = body_budget.saturating_sub(head_chars);
    let omitted = total_chars.saturating_sub(head_chars + tail_chars);
    let head: String = collapsed.chars().take(head_chars).collect();
    let tail: String = collapsed
        .chars()
        .skip(total_chars.saturating_sub(tail_chars))
        .collect();
    format!("{head}\n...[{omitted} chars omitted]...\n{tail}")
}

fn is_aider_banner_line(trimmed: &str) -> bool {
    const PREFIXES: &[&str] = &[
        "Aider v",
        "Main model:",
        "Weak model:",
        "Git repo:",
        "Repo-map:",
        "Tokens:",
        "Cost:",
        "Model: ",
        "Added ",
        "You can skip this check",
    ];
    if PREFIXES.iter().any(|p| trimmed.starts_with(p)) {
        return true;
    }
    trimmed.len() >= 3
        && (trimmed.chars().all(|c| c == '─' || c == '━' || c == '═')
            || trimmed.chars().all(|c| c == '-'))
}

pub fn parse_cli_output_line(
    harness_kind: &str,
    line: &str,
) -> (Vec<CliStreamEvent>, ParsedLineMeta) {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return (Vec::new(), ParsedLineMeta::default());
    }

    let canonical = normalize_harness_kind(harness_kind);
    let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
        if canonical == "aider" && is_aider_banner_line(trimmed) {
            return (Vec::new(), ParsedLineMeta::default());
        }
        return (
            vec![CliStreamEvent::Delta {
                delta: format!("{line}\n"),
            }],
            ParsedLineMeta::default(),
        );
    };

    let mut events = Vec::new();
    let mut meta = ParsedLineMeta::default();
    let ev_type = val.get("type").and_then(Value::as_str).unwrap_or("");
    let top_role = val.get("role").and_then(Value::as_str).unwrap_or("");

    // Skip Kimi CLI metadata banner lines while extracting session_id from session.resume_hint
    if top_role == "meta" || ev_type == "system.version" {
        if ev_type == "session.resume_hint" {
            if let Some(sid) = val.get("session_id").and_then(Value::as_str) {
                if !sid.is_empty() {
                    meta.external_session_id = Some(sid.to_string());
                }
            }
        }
        return (events, meta);
    }

    if let Some(sid) = val
        .get("session_id")
        .or_else(|| val.get("thread_id"))
        .or_else(|| val.get("conversationId"))
        .or_else(|| val.get("conversation_id"))
        .and_then(Value::as_str)
    {
        if !sid.is_empty() {
            meta.external_session_id = Some(sid.to_string());
        }
    }
    meta.model = extract_line_model(&val);

    match ev_type {
        // Claude Code --include-partial-messages streaming token events
        "stream_event" => {
            if let Some(inner) = val.get("event") {
                let inner_type = inner.get("type").and_then(Value::as_str).unwrap_or("");
                if inner_type == "content_block_start" {
                    if let Some(cb) = inner.get("content_block") {
                        if cb.get("type").and_then(Value::as_str) == Some("tool_use") {
                            let id = cb
                                .get("id")
                                .and_then(Value::as_str)
                                .unwrap_or("tool")
                                .to_string();
                            let name = cb
                                .get("name")
                                .and_then(Value::as_str)
                                .unwrap_or("tool")
                                .to_string();
                            events.push(CliStreamEvent::ToolCall {
                                tool_call_id: id,
                                tool_name: name,
                                input_preview: String::new(),
                            });
                        }
                    }
                } else if inner_type == "content_block_delta" {
                    if let Some(delta_obj) = inner.get("delta") {
                        let d_type = delta_obj.get("type").and_then(Value::as_str).unwrap_or("");
                        match d_type {
                            "text_delta" => {
                                if let Some(text) = delta_obj.get("text").and_then(Value::as_str) {
                                    if !text.is_empty() {
                                        meta.is_partial_stream_delta = true;
                                        events.push(CliStreamEvent::Delta {
                                            delta: text.to_string(),
                                        });
                                    }
                                }
                            }
                            "thinking_delta" => {
                                if let Some(t) = delta_obj.get("thinking").and_then(Value::as_str) {
                                    if !t.is_empty() {
                                        meta.is_partial_stream_delta = true;
                                        events.push(CliStreamEvent::Thinking {
                                            delta: t.to_string(),
                                        });
                                    }
                                }
                            }
                            _ => {}
                        }
                    }
                }
            }
        }
        // Claude Code / Gemini stream-json assistant blocks
        "assistant" => {
            if let Some(blocks) = val
                .get("message")
                .and_then(|m| m.get("content"))
                .and_then(Value::as_array)
            {
                for b in blocks {
                    let b_type = b.get("type").and_then(Value::as_str).unwrap_or("");
                    match b_type {
                        "text" => {
                            if let Some(t) = b.get("text").and_then(Value::as_str) {
                                if !t.is_empty() {
                                    events.push(CliStreamEvent::Delta {
                                        delta: t.to_string(),
                                    });
                                }
                            }
                        }
                        "thinking" => {
                            if let Some(t) = b.get("thinking").and_then(Value::as_str) {
                                if !t.is_empty() {
                                    events.push(CliStreamEvent::Thinking {
                                        delta: t.to_string(),
                                    });
                                }
                            }
                        }
                        "tool_use" => {
                            let id = b
                                .get("id")
                                .and_then(Value::as_str)
                                .unwrap_or("tool")
                                .to_string();
                            let name = b
                                .get("name")
                                .and_then(Value::as_str)
                                .unwrap_or("tool")
                                .to_string();
                            let input_preview = b
                                .get("input")
                                .map(|v| preview_json(v, TOOL_INPUT_PREVIEW_MAX_CHARS))
                                .unwrap_or_default();
                            events.push(CliStreamEvent::ToolCall {
                                tool_call_id: id,
                                tool_name: name,
                                input_preview,
                            });
                        }
                        _ => {}
                    }
                }
            }
        }
        "user" => {
            if let Some(blocks) = val
                .get("message")
                .and_then(|m| m.get("content"))
                .and_then(Value::as_array)
            {
                for b in blocks {
                    if b.get("type").and_then(Value::as_str) == Some("tool_result") {
                        let id = b
                            .get("tool_use_id")
                            .and_then(Value::as_str)
                            .unwrap_or("tool")
                            .to_string();
                        let output_preview = b
                            .get("content")
                            .map(|v| preview_json(v, TOOL_OUTPUT_PREVIEW_MAX_CHARS))
                            .unwrap_or_default();
                        let is_error = b.get("is_error").and_then(Value::as_bool).unwrap_or(false);
                        events.push(CliStreamEvent::ToolResult {
                            tool_call_id: id,
                            tool_name: "tool".to_string(),
                            output_preview,
                            is_error,
                        });
                    }
                }
            }
        }
        "result" => {
            if let Some(r) = val.get("result").and_then(Value::as_str) {
                if !r.is_empty() {
                    meta.result_text = Some(r.to_string());
                }
            }
            if let Some(u) = val.get("usage") {
                meta.input_tokens = u.get("input_tokens").and_then(Value::as_u64);
                meta.output_tokens = u.get("output_tokens").and_then(Value::as_u64);
            }
        }
        // Codex / Taiyi JSONL events
        "thread.started" => {
            if let Some(tid) = val
                .get("thread_id")
                .or_else(|| val.get("conversationId"))
                .or_else(|| val.get("conversation_id"))
                .and_then(Value::as_str)
            {
                meta.external_session_id = Some(tid.to_string());
            }
        }
        "item.started" | "item.completed" | "item.updated" => {
            if let Some(item) = val.get("item") {
                let itype = item.get("type").and_then(Value::as_str).unwrap_or("");
                let iid = item
                    .get("id")
                    .and_then(Value::as_str)
                    .unwrap_or("codex_item")
                    .to_string();
                match itype {
                    "agent_message" | "assistant_message" | "message" => {
                        if let Some(text) = item
                            .get("delta")
                            .or_else(|| {
                                if ev_type == "item.completed" {
                                    item.get("text").or_else(|| item.get("content"))
                                } else {
                                    None
                                }
                            })
                            .and_then(Value::as_str)
                        {
                            if !text.is_empty() {
                                if item.get("delta").is_some() {
                                    meta.is_partial_stream_delta = true;
                                }
                                events.push(CliStreamEvent::Delta {
                                    delta: text.to_string(),
                                });
                            }
                        }
                    }
                    "reasoning" => {
                        if ev_type == "item.completed" {
                            if let Some(text) = item.get("text").and_then(Value::as_str) {
                                if !text.is_empty() {
                                    events.push(CliStreamEvent::Thinking {
                                        delta: text.to_string(),
                                    });
                                }
                            }
                        }
                    }
                    "command_execution" | "mcp_tool_call" | "file_change" => {
                        let name = item
                            .get("command")
                            .or_else(|| item.get("tool"))
                            .and_then(Value::as_str)
                            .unwrap_or(itype)
                            .to_string();
                        if ev_type == "item.started" {
                            events.push(CliStreamEvent::ToolCall {
                                tool_call_id: iid,
                                tool_name: name,
                                input_preview: preview_json(item, TOOL_INPUT_PREVIEW_MAX_CHARS),
                            });
                        } else {
                            let is_error = item
                                .get("exit_code")
                                .and_then(Value::as_i64)
                                .is_some_and(|c| c != 0);
                            let out = item
                                .get("aggregated_output")
                                .filter(|v| !v.is_null())
                                .map(|v| preview_json(v, TOOL_OUTPUT_PREVIEW_MAX_CHARS))
                                .unwrap_or_default();
                            events.push(CliStreamEvent::ToolResult {
                                tool_call_id: iid,
                                tool_name: name,
                                output_preview: out,
                                is_error,
                            });
                        }
                    }
                    _ => {}
                }
            }
        }
        // Taiyi JSONL exec events
        "agent_message.delta" => {
            if let Some(text) = val
                .get("text")
                .or_else(|| val.get("delta"))
                .and_then(Value::as_str)
            {
                if !text.is_empty() {
                    meta.is_partial_stream_delta = true;
                    events.push(CliStreamEvent::Delta {
                        delta: text.to_string(),
                    });
                }
            }
        }
        "thinking.delta" | "reasoning.delta" => {
            if let Some(text) = val
                .get("text")
                .or_else(|| val.get("delta"))
                .and_then(Value::as_str)
            {
                if !text.is_empty() {
                    meta.is_partial_stream_delta = true;
                    events.push(CliStreamEvent::Thinking {
                        delta: text.to_string(),
                    });
                }
            }
        }
        "tool.started" | "tool_call.started" => {
            let id = val
                .get("callId")
                .or_else(|| val.get("call_id"))
                .or_else(|| val.get("toolCallId"))
                .or_else(|| val.get("id"))
                .and_then(Value::as_str)
                .unwrap_or("taiyi_tool")
                .to_string();
            let name = val
                .get("toolName")
                .or_else(|| val.get("tool"))
                .or_else(|| val.get("name"))
                .and_then(Value::as_str)
                .unwrap_or("tool")
                .to_string();
            let input_preview = val
                .get("args")
                .or_else(|| val.get("input"))
                .map(|v| preview_json(v, TOOL_INPUT_PREVIEW_MAX_CHARS))
                .unwrap_or_default();
            events.push(CliStreamEvent::ToolCall {
                tool_call_id: id,
                tool_name: name,
                input_preview,
            });
        }
        "tool.completed" | "tool_call.completed" => {
            let id = val
                .get("callId")
                .or_else(|| val.get("call_id"))
                .or_else(|| val.get("toolCallId"))
                .or_else(|| val.get("id"))
                .and_then(Value::as_str)
                .unwrap_or("taiyi_tool")
                .to_string();
            let name = val
                .get("toolName")
                .or_else(|| val.get("tool"))
                .or_else(|| val.get("name"))
                .and_then(Value::as_str)
                .unwrap_or("tool")
                .to_string();
            let is_error = val
                .get("isError")
                .or_else(|| val.get("is_error"))
                .and_then(Value::as_bool)
                .unwrap_or_else(|| val.get("error").is_some_and(|e| !e.is_null()));
            let out = val
                .get("output")
                .or_else(|| val.get("result"))
                .or_else(|| val.get("error"))
                .map(|v| preview_json(v, TOOL_OUTPUT_PREVIEW_MAX_CHARS))
                .unwrap_or_default();
            events.push(CliStreamEvent::ToolResult {
                tool_call_id: id,
                tool_name: name,
                output_preview: out,
                is_error,
            });
        }
        "turn.completed" => {
            if let Some(ans) = val
                .get("answer")
                .or_else(|| val.get("result"))
                .and_then(Value::as_str)
            {
                if !ans.is_empty() {
                    meta.result_text = Some(ans.to_string());
                }
            }
            if let Some(u) = val.get("usage") {
                meta.input_tokens = u
                    .get("input_tokens")
                    .or_else(|| u.get("inputTokens"))
                    .and_then(Value::as_u64);
                meta.output_tokens = u
                    .get("output_tokens")
                    .or_else(|| u.get("outputTokens"))
                    .and_then(Value::as_u64);
            }
        }
        // Pi JSON mode events
        "message_update" => {
            if let Some(ae) = val.get("assistantMessageEvent") {
                let ae_type = ae.get("type").and_then(Value::as_str).unwrap_or("");
                if let Some(delta) = ae.get("delta").and_then(Value::as_str) {
                    if !delta.is_empty() {
                        match ae_type {
                            "text_delta" => events.push(CliStreamEvent::Delta {
                                delta: delta.to_string(),
                            }),
                            "thinking_delta" => events.push(CliStreamEvent::Thinking {
                                delta: delta.to_string(),
                            }),
                            _ => {}
                        }
                    }
                }
            }
        }
        // Cursor Agent stream-json events
        "thinking" => {
            let subtype = val.get("subtype").and_then(Value::as_str).unwrap_or("");
            if subtype != "completed" {
                if let Some(delta) = val.get("text").and_then(Value::as_str) {
                    if !delta.is_empty() {
                        events.push(CliStreamEvent::Thinking {
                            delta: delta.to_string(),
                        });
                    }
                }
            }
        }
        "tool_call" => {
            let subtype = val.get("subtype").and_then(Value::as_str).unwrap_or("started");
            let id = val
                .get("call_id")
                .or_else(|| val.get("id"))
                .and_then(Value::as_str)
                .unwrap_or("cursor_tool")
                .to_string();
            let tc_obj = val.get("tool_call").and_then(Value::as_object);
            let (name, args_val) = tc_obj
                .and_then(|map| {
                    map.iter().next().map(|(k, v)| {
                        (
                            k.trim_end_matches("ToolCall").to_string(),
                            v.get("args").or_else(|| v.get("result")).unwrap_or(v),
                        )
                    })
                })
                .unwrap_or_else(|| ("tool".to_string(), &Value::Null));
            if subtype == "completed" {
                events.push(CliStreamEvent::ToolResult {
                    tool_call_id: id,
                    tool_name: name,
                    output_preview: preview_json(args_val, TOOL_OUTPUT_PREVIEW_MAX_CHARS),
                    is_error: false,
                });
            } else {
                events.push(CliStreamEvent::ToolCall {
                    tool_call_id: id,
                    tool_name: name,
                    input_preview: preview_json(args_val, TOOL_INPUT_PREVIEW_MAX_CHARS),
                });
            }
        }
        "tool_execution_start" => {
            let id = val
                .get("toolCallId")
                .and_then(Value::as_str)
                .unwrap_or("pi_tool")
                .to_string();
            let name = val
                .get("toolName")
                .and_then(Value::as_str)
                .unwrap_or("tool")
                .to_string();
            let input_preview = val
                .get("args")
                .map(|v| preview_json(v, TOOL_INPUT_PREVIEW_MAX_CHARS))
                .unwrap_or_default();
            events.push(CliStreamEvent::ToolCall {
                tool_call_id: id,
                tool_name: name,
                input_preview,
            });
        }
        "tool_execution_end" => {
            let id = val
                .get("toolCallId")
                .and_then(Value::as_str)
                .unwrap_or("pi_tool")
                .to_string();
            let name = val
                .get("toolName")
                .and_then(Value::as_str)
                .unwrap_or("tool")
                .to_string();
            let is_error = val.get("isError").and_then(Value::as_bool).unwrap_or(false);
            let out = val
                .get("result")
                .map(|v| preview_json(v, TOOL_OUTPUT_PREVIEW_MAX_CHARS))
                .unwrap_or_default();
            events.push(CliStreamEvent::ToolResult {
                tool_call_id: id,
                tool_name: name,
                output_preview: out,
                is_error,
            });
        }
        // Cline headless JSON output (`type: "say"`)
        "say" => {
            let say_kind = val.get("say").and_then(Value::as_str).unwrap_or("");
            let text = val.get("text").and_then(Value::as_str).unwrap_or("");
            if !text.is_empty() {
                match say_kind {
                    "text" | "completion_result" => events.push(CliStreamEvent::Delta {
                        delta: text.to_string(),
                    }),
                    "reasoning" => events.push(CliStreamEvent::Thinking {
                        delta: text.to_string(),
                    }),
                    _ => {}
                }
            }
        }
        // Generic streaming text fallback (e.g. Gemini stream-json message/delta, Goose message.content[])
        "message" | "content_block_delta" => {
            if let Some(msg_arr) = val.pointer("/message/content").and_then(Value::as_array) {
                let msg_role = val
                    .pointer("/message/role")
                    .and_then(Value::as_str)
                    .unwrap_or("assistant");
                if msg_role != "user" {
                    for part in msg_arr {
                        match part.get("type").and_then(Value::as_str).unwrap_or("") {
                            "text" => {
                                if let Some(t) = part.get("text").and_then(Value::as_str) {
                                    if !t.is_empty() {
                                        events.push(CliStreamEvent::Delta {
                                            delta: t.to_string(),
                                        });
                                    }
                                }
                            }
                            "toolRequest" => {
                                let id = part
                                    .get("id")
                                    .and_then(Value::as_str)
                                    .unwrap_or("goose_tool")
                                    .to_string();
                                let tc = part.pointer("/toolCall/value");
                                let name = tc
                                    .and_then(|v| v.get("name"))
                                    .and_then(Value::as_str)
                                    .unwrap_or("tool")
                                    .to_string();
                                let input_preview = tc
                                    .and_then(|v| v.get("arguments"))
                                    .map(|v| preview_json(v, TOOL_INPUT_PREVIEW_MAX_CHARS))
                                    .unwrap_or_default();
                                events.push(CliStreamEvent::ToolCall {
                                    tool_call_id: id,
                                    tool_name: name,
                                    input_preview,
                                });
                            }
                            "toolResponse" => {
                                let id = part
                                    .get("id")
                                    .and_then(Value::as_str)
                                    .unwrap_or("goose_tool")
                                    .to_string();
                                let tr = part.get("toolResult");
                                let is_error = tr
                                    .and_then(|v| v.get("status"))
                                    .and_then(Value::as_str)
                                    .is_some_and(|s| s == "error");
                                let out = tr
                                    .and_then(|v| v.get("value").or_else(|| v.get("error")))
                                    .map(|v| preview_json(v, TOOL_OUTPUT_PREVIEW_MAX_CHARS))
                                    .unwrap_or_default();
                                events.push(CliStreamEvent::ToolResult {
                                    tool_call_id: id,
                                    tool_name: "tool".to_string(),
                                    output_preview: out,
                                    is_error,
                                });
                            }
                            _ => {}
                        }
                    }
                }
            } else {
                let delta = val
                    .get("content")
                    .or_else(|| val.get("delta").and_then(|d| d.get("text")))
                    .or_else(|| val.get("text"))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                let role = val.get("role").and_then(Value::as_str).unwrap_or("assistant");
                if !delta.is_empty() && role != "user" {
                    events.push(CliStreamEvent::Delta {
                        delta: delta.to_string(),
                    });
                }
            }
        }
        _ => {
            if top_role == "assistant" {
                if let Some(text) = val.get("content").and_then(Value::as_str) {
                    if !text.is_empty() {
                        events.push(CliStreamEvent::Delta {
                            delta: text.to_string(),
                        });
                    }
                } else if let Some(arr) = val.get("content").and_then(Value::as_array) {
                    for part in arr {
                        if let Some(t) = part.get("text").and_then(Value::as_str) {
                            if !t.is_empty() {
                                events.push(CliStreamEvent::Delta {
                                    delta: t.to_string(),
                                });
                            }
                        }
                    }
                }
            }
            if matches!(
                canonical,
                "gemini-cli"
                    | "kimi-code"
                    | "qoder"
                    | "taiyi"
                    | "workbuddy"
                    | "codebuddy"
                    | "goose"
                    | "amp"
                    | "droid"
                    | "cline"
                    | "kiro"
                    | "auggie"
                    | "kilo"
                    | "crush"
                    | "vibe"
                    | "openhands"
                    | "rovo-dev"
                    | "roo-code"
                    | "plandex"
            ) && (ev_type == "error" || ev_type == "turn.failed")
            {
                let msg = val
                    .get("message")
                    .or_else(|| val.pointer("/error/message"))
                    .and_then(Value::as_str)
                    .unwrap_or("CLI error");
                events.push(CliStreamEvent::Error {
                    message: classify_cli_error(canonical, msg, 1),
                    exit_code: 1,
                    stderr: String::new(),
                });
            }
        }
    }

    (events, meta)
}

pub(crate) fn to_sse_event(ev: &CliStreamEvent) -> Result<Event, Infallible> {
    let name = match ev {
        CliStreamEvent::Start { .. } => "start",
        CliStreamEvent::Status { .. } => "status",
        CliStreamEvent::Thinking { .. } => "thinking",
        CliStreamEvent::ToolCall { .. } => "tool_call",
        CliStreamEvent::ToolOutputDelta { .. } => "tool_output_delta",
        CliStreamEvent::ToolResult { .. } => "tool_result",
        CliStreamEvent::PermissionRequest { .. } => "permission_request",
        CliStreamEvent::PermissionResolved { .. } => "permission_resolved",
        CliStreamEvent::UsageUpdate { .. } => "usage_update",
        CliStreamEvent::TurnChangeSet { .. } => "turn_change_set",
        CliStreamEvent::Delta { .. } => "delta",
        CliStreamEvent::Done { .. } => "done",
        CliStreamEvent::Error { .. } => "error",
    };
    let data = serde_json::to_string(ev).unwrap_or_else(|_| "{}".to_string());
    Ok(Event::default().event(name).data(data))
}
