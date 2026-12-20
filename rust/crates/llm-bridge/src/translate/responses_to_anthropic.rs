use serde_json::{json, Value};

fn image_url_to_anthropic_block(url: &str) -> Option<Value> {
    if let Some(rest) = url.strip_prefix("data:") {
        let (meta, data) = rest.split_once(',')?;
        let mime = meta.strip_suffix(";base64")?;
        if !mime.is_empty() && !data.is_empty() {
            return Some(json!({
                "type": "image",
                "source": {
                    "type": "base64",
                    "media_type": mime,
                    "data": data
                }
            }));
        }
        return None;
    }
    if url.starts_with("http://") || url.starts_with("https://") {
        return Some(json!({
            "type": "image",
            "source": {
                "type": "url",
                "url": url
            }
        }));
    }
    None
}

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
                        let blocks = match item.get("content") {
                            Some(Value::String(s)) if !s.is_empty() => {
                                vec![json!({ "type": "text", "text": s })]
                            }
                            Some(Value::Array(parts)) => {
                                let mut out_blocks = Vec::new();
                                for p in parts {
                                    match p.get("type").and_then(Value::as_str) {
                                        Some("input_image") => {
                                            let url = p
                                                .get("image_url")
                                                .and_then(|v| {
                                                    v.as_str().or_else(|| v.get("url").and_then(Value::as_str))
                                                });
                                            if let Some(u) = url {
                                                if let Some(block) = image_url_to_anthropic_block(u) {
                                                    out_blocks.push(block);
                                                }
                                            }
                                        }
                                        Some("input_text") | Some("output_text") | Some("text") | None => {
                                            if let Some(t) = p.get("text").and_then(Value::as_str) {
                                                if !t.is_empty() {
                                                    out_blocks.push(json!({ "type": "text", "text": t }));
                                                }
                                            }
                                        }
                                        _ => {}
                                    }
                                }
                                out_blocks
                            }
                            _ => Vec::new(),
                        };
                        if !blocks.is_empty() {
                            messages.push(json!({
                                "role": role,
                                "content": blocks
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn translates_responses_input_image_to_anthropic_image_blocks() {
        let req = json!({
            "model": "claude-sonnet-4",
            "input": [{
                "type": "message",
                "role": "user",
                "content": [
                    { "type": "input_text", "text": "Inspect this" },
                    { "type": "input_image", "image_url": "data:image/jpeg;base64,/9j/4AAQ" },
                    { "type": "input_image", "image_url": { "url": "https://example.com/pic.png" } }
                ]
            }]
        });
        let out = responses_request_to_anthropic(&req);
        let content = out["messages"][0]["content"].as_array().unwrap();
        assert_eq!(content.len(), 3);
        assert_eq!(content[0]["type"], "text");
        assert_eq!(content[1]["type"], "image");
        assert_eq!(content[1]["source"]["type"], "base64");
        assert_eq!(content[1]["source"]["media_type"], "image/jpeg");
        assert_eq!(content[1]["source"]["data"], "/9j/4AAQ");
        assert_eq!(content[2]["type"], "image");
        assert_eq!(content[2]["source"]["type"], "url");
        assert_eq!(content[2]["source"]["url"], "https://example.com/pic.png");
    }
}
