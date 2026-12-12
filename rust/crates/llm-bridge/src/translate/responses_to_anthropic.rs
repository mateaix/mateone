use serde_json::{json, Value};

pub fn responses_request_to_anthropic(req: &Value) -> Value {
    let model = req
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("claude-sonnet-4-20250514");
    let max_tokens = req
        .get("max_output_tokens")
        .and_then(Value::as_u64)
        .unwrap_or(4096);
    let stream = req.get("stream").and_then(Value::as_bool).unwrap_or(false);

    let mut messages = Vec::new();
    match req.get("input") {
        Some(Value::String(text)) => {
            messages.push(json!({
                "role": "user",
                "content": [{ "type": "text", "text": text }]
            }));
        }
        Some(Value::Array(items)) => {
            for item in items {
                match item.get("type").and_then(Value::as_str) {
                    Some("function_call") => {
                        let call_id = item.get("call_id").and_then(Value::as_str).unwrap_or("call_0");
                        let name = item.get("name").and_then(Value::as_str).unwrap_or("tool");
                        let input: Value = item
                            .get("arguments")
                            .and_then(Value::as_str)
                            .and_then(|s| serde_json::from_str(s).ok())
                            .unwrap_or_else(|| json!({}));
                        messages.push(json!({
                            "role": "assistant",
                            "content": [{ "type": "tool_use", "id": call_id, "name": name, "input": input }]
                        }));
                    }
                    Some("function_call_output") => {
                        let call_id = item.get("call_id").and_then(Value::as_str).unwrap_or("call_0");
                        let output = item.get("output").and_then(Value::as_str).unwrap_or("");
                        messages.push(json!({
                            "role": "user",
                            "content": [{ "type": "tool_result", "tool_use_id": call_id, "content": output }]
                        }));
                    }
                    _ => {
                        let role = item.get("role").and_then(Value::as_str).unwrap_or("user");
                        let text = match item.get("content") {
                            Some(Value::String(s)) => s.clone(),
                            Some(Value::Array(parts)) => parts
                                .iter()
                                .filter_map(|p| p.get("text").and_then(Value::as_str))
                                .collect::<Vec<_>>()
                                .join("\n"),
                            _ => String::new(),
                        };
                        if !text.is_empty() {
                            messages.push(json!({
                                "role": role,
                                "content": [{ "type": "text", "text": text }]
                            }));
                        }
                    }
                }
            }
        }
        _ => {}
    }

    let mut out = json!({
        "model": model,
        "max_tokens": max_tokens,
        "messages": messages,
        "stream": stream
    });
    if let Some(inst) = req.get("instructions").and_then(Value::as_str) {
        out["system"] = Value::String(inst.to_string());
    }
    if let Some(tools) = req.get("tools").and_then(Value::as_array) {
        let converted: Vec<Value> = tools
            .iter()
            .filter_map(|t| {
                let name = t.get("name").and_then(Value::as_str)?;
                Some(json!({
                    "name": name,
                    "description": t.get("description").and_then(Value::as_str).unwrap_or(""),
                    "input_schema": t.get("parameters").cloned().unwrap_or_else(|| json!({"type": "object", "properties": {}}))
                }))
            })
            .collect();
        if !converted.is_empty() {
            out["tools"] = Value::Array(converted);
        }
    }
    out
}

pub fn anthropic_response_to_responses(resp: &Value) -> Value {
    let id = resp
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or("resp_mateone");
    let model = resp
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("claude-sonnet-4-20250514");

    let mut output = Vec::new();
    let mut text_parts = Vec::new();

    if let Some(blocks) = resp.get("content").and_then(Value::as_array) {
        for block in blocks {
            match block.get("type").and_then(Value::as_str) {
                Some("text") => {
                    if let Some(t) = block.get("text").and_then(Value::as_str) {
                        text_parts.push(json!({ "type": "output_text", "text": t }));
                    }
                }
                Some("tool_use") => {
                    if !text_parts.is_empty() {
                        output.push(json!({
                            "type": "message",
                            "role": "assistant",
                            "content": std::mem::take(&mut text_parts)
                        }));
                    }
                    let call_id = block.get("id").and_then(Value::as_str).unwrap_or("call_0");
                    let name = block.get("name").and_then(Value::as_str).unwrap_or("tool");
                    let args = block
                        .get("input")
                        .map(|v| v.to_string())
                        .unwrap_or_else(|| "{}".to_string());
                    output.push(json!({
                        "type": "function_call",
                        "call_id": call_id,
                        "name": name,
                        "arguments": args
                    }));
                }
                _ => {}
            }
        }
    }
    if !text_parts.is_empty() {
        output.push(json!({
            "type": "message",
            "role": "assistant",
            "content": text_parts
        }));
    }

    let in_tok = resp
        .pointer("/usage/input_tokens")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let out_tok = resp
        .pointer("/usage/output_tokens")
        .and_then(Value::as_u64)
        .unwrap_or(0);

    json!({
        "id": id,
        "object": "response",
        "status": "completed",
        "model": model,
        "output": output,
        "usage": {
            "input_tokens": in_tok,
            "output_tokens": out_tok,
            "total_tokens": in_tok + out_tok
        }
    })
}

pub struct AnthropicToResponsesSseState {
    response_id: String,
    model: String,
    output_tokens: u64,
}

impl AnthropicToResponsesSseState {
    pub fn new(model: impl Into<String>) -> Self {
        Self {
            response_id: "resp_stream_1".to_string(),
            model: model.into(),
            output_tokens: 0,
        }
    }

    pub fn push_event(&mut self, event_name: &str, data: &Value) -> Vec<(String, Value)> {
        let mut out = Vec::new();
        let kind = data
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or(event_name);

        match kind {
            "message_start" => {
                if let Some(id) = data.pointer("/message/id").and_then(Value::as_str) {
                    self.response_id = id.to_string();
                }
                out.push((
                    "response.created".to_string(),
                    json!({
                        "type": "response.created",
                        "response": {
                            "id": self.response_id,
                            "object": "response",
                            "status": "in_progress",
                            "model": self.model
                        }
                    }),
                ));
            }
            "content_block_start" => {
                if let Some(cb) = data.get("content_block") {
                    if cb.get("type").and_then(Value::as_str) == Some("tool_use") {
                        out.push((
                            "response.output_item.added".to_string(),
                            json!({
                                "type": "response.output_item.added",
                                "item": {
                                    "type": "function_call",
                                    "call_id": cb.get("id").and_then(Value::as_str).unwrap_or("call_1"),
                                    "name": cb.get("name").and_then(Value::as_str).unwrap_or("tool"),
                                    "arguments": ""
                                }
                            }),
                        ));
                    }
                }
            }
            "content_block_delta" => {
                let delta_type = data.pointer("/delta/type").and_then(Value::as_str);
                match delta_type {
                    Some("text_delta") => {
                        let text = data.pointer("/delta/text").and_then(Value::as_str).unwrap_or("");
                        out.push((
                            "response.output_text.delta".to_string(),
                            json!({
                                "type": "response.output_text.delta",
                                "delta": text
                            }),
                        ));
                    }
                    Some("input_json_delta") => {
                        let partial = data
                            .pointer("/delta/partial_json")
                            .and_then(Value::as_str)
                            .unwrap_or("");
                        out.push((
                            "response.function_call_arguments.delta".to_string(),
                            json!({
                                "type": "response.function_call_arguments.delta",
                                "delta": partial
                            }),
                        ));
                    }
                    _ => {}
                }
            }
            "message_delta" => {
                if let Some(tok) = data.pointer("/usage/output_tokens").and_then(Value::as_u64) {
                    self.output_tokens = tok;
                }
            }
            "message_stop" => {
                out.push((
                    "response.completed".to_string(),
                    json!({
                        "type": "response.completed",
                        "response": {
                            "id": self.response_id,
                            "object": "response",
                            "status": "completed",
                            "model": self.model,
                            "usage": { "output_tokens": self.output_tokens }
                        }
                    }),
                ));
            }
            _ => {}
        }

        out
    }
}
