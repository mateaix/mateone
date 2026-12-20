use serde_json::{json, Value};

fn anthropic_image_to_url(block: &Value) -> Option<String> {
    let source = block.get("source")?;
    match source.get("type").and_then(Value::as_str) {
        Some("base64") => {
            let data = source.get("data").and_then(Value::as_str)?;
            if data.is_empty() {
                return None;
            }
            let mime = source
                .get("media_type")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .unwrap_or("image/png");
            Some(format!("data:{mime};base64,{data}"))
        }
        Some("url") => source
            .get("url")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string),
        _ => None,
    }
}

fn translate_tool_result_output(content: Option<&Value>) -> Value {
    match content {
        Some(Value::String(s)) => Value::String(s.clone()),
        Some(Value::Array(items)) => {
            let mut has_image = false;
            let mut parts = Vec::new();
            for item in items {
                match item.get("type").and_then(Value::as_str) {
                    Some("image") => {
                        if let Some(url) = anthropic_image_to_url(item) {
                            has_image = true;
                            parts.push(json!({ "type": "input_image", "image_url": url }));
                        }
                    }
                    Some("text") => {
                        if let Some(t) = item.get("text").and_then(Value::as_str) {
                            parts.push(json!({ "type": "input_text", "text": t }));
                        }
                    }
                    _ => parts.push(json!({ "type": "input_text", "text": item.to_string() })),
                }
            }
            if has_image {
                Value::Array(parts)
            } else {
                Value::String(Value::Array(items.clone()).to_string())
            }
        }
        Some(v) => Value::String(v.to_string()),
        None => Value::String(String::new()),
    }
}

pub fn anthropic_request_to_responses(req: &Value) -> Value {
    let model = req.get("model").and_then(Value::as_str).unwrap_or("gpt-5");
    let stream = req.get("stream").and_then(Value::as_bool).unwrap_or(false);
    let max_output_tokens = req.get("max_tokens").and_then(Value::as_u64).unwrap_or(4096);

    let instructions = match req.get("system") {
        Some(Value::String(s)) => Some(s.clone()),
        Some(Value::Array(arr)) => {
            let joined: Vec<&str> = arr
                .iter()
                .filter_map(|b| b.get("text").and_then(Value::as_str))
                .collect();
            if joined.is_empty() {
                None
            } else {
                Some(joined.join("\n"))
            }
        }
        _ => None,
    };

    let mut input_items = Vec::new();
    if let Some(messages) = req.get("messages").and_then(Value::as_array) {
        for msg in messages {
            let role = msg.get("role").and_then(Value::as_str).unwrap_or("user");
            match msg.get("content") {
                Some(Value::String(text)) => {
                    input_items.push(json!({
                        "type": "message",
                        "role": role,
                        "content": [{ "type": if role == "assistant" { "output_text" } else { "input_text" }, "text": text }]
                    }));
                }
                Some(Value::Array(blocks)) => {
                    let mut content_parts = Vec::new();
                    for block in blocks {
                        match block.get("type").and_then(Value::as_str) {
                            Some("text") => {
                                if let Some(t) = block.get("text").and_then(Value::as_str) {
                                    content_parts.push(json!({
                                        "type": if role == "assistant" { "output_text" } else { "input_text" },
                                        "text": t
                                    }));
                                }
                            }
                            Some("image") => {
                                if let Some(url) = anthropic_image_to_url(block) {
                                    content_parts.push(json!({
                                        "type": "input_image",
                                        "image_url": url
                                    }));
                                }
                            }
                            Some("tool_use") => {
                                if !content_parts.is_empty() {
                                    input_items.push(json!({
                                        "type": "message",
                                        "role": role,
                                        "content": std::mem::take(&mut content_parts)
                                    }));
                                }
                                let call_id = block.get("id").and_then(Value::as_str).unwrap_or("call_0");
                                let name = block.get("name").and_then(Value::as_str).unwrap_or("tool");
                                let args = block
                                    .get("input")
                                    .map(|v| v.to_string())
                                    .unwrap_or_else(|| "{}".to_string());
                                input_items.push(json!({
                                    "type": "function_call",
                                    "call_id": call_id,
                                    "name": name,
                                    "arguments": args
                                }));
                            }
                            Some("tool_result") => {
                                if !content_parts.is_empty() {
                                    input_items.push(json!({
                                        "type": "message",
                                        "role": role,
                                        "content": std::mem::take(&mut content_parts)
                                    }));
                                }
                                let call_id = block.get("tool_use_id").and_then(Value::as_str).unwrap_or("call_0");
                                let output = translate_tool_result_output(block.get("content"));
                                input_items.push(json!({
                                    "type": "function_call_output",
                                    "call_id": call_id,
                                    "output": output
                                }));
                            }
                            _ => {}
                        }
                    }
                    if !content_parts.is_empty() {
                        input_items.push(json!({
                            "type": "message",
                            "role": role,
                            "content": content_parts
                        }));
                    }
                }
                _ => {}
            }
        }
    }

    let mut out = json!({
        "model": model,
        "input": input_items,
        "max_output_tokens": max_output_tokens,
        "stream": stream,
    });

    if let Some(inst) = instructions {
        out["instructions"] = Value::String(inst);
    }
    if let Some(temp) = req.get("temperature") {
        out["temperature"] = temp.clone();
    }
    if let Some(tools) = req.get("tools").and_then(Value::as_array) {
        let converted: Vec<Value> = tools
            .iter()
            .map(|t| {
                json!({
                    "type": "function",
                    "name": t.get("name").and_then(Value::as_str).unwrap_or("tool"),
                    "description": t.get("description").and_then(Value::as_str).unwrap_or(""),
                    "parameters": t.get("input_schema").cloned().unwrap_or_else(|| json!({"type": "object", "properties": {}})),
                })
            })
            .collect();
        if !converted.is_empty() {
            out["tools"] = Value::Array(converted);
        }
    }
    out
}

pub fn responses_response_to_anthropic(resp: &Value, fallback_model: &str) -> Value {
    let id = resp
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or("msg_mateone");
    let model = resp
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or(fallback_model);

    let mut content = Vec::new();
    let mut saw_tool_use = false;

    if let Some(output) = resp.get("output").and_then(Value::as_array) {
        for item in output {
            match item.get("type").and_then(Value::as_str) {
                Some("message") => {
                    if let Some(parts) = item.get("content").and_then(Value::as_array) {
                        for part in parts {
                            if let Some(text) = part.get("text").and_then(Value::as_str) {
                                content.push(json!({ "type": "text", "text": text }));
                            }
                        }
                    }
                }
                Some("function_call") => {
                    saw_tool_use = true;
                    let call_id = item
                        .get("call_id")
                        .and_then(Value::as_str)
                        .unwrap_or("toolu_0");
                    let name = item.get("name").and_then(Value::as_str).unwrap_or("tool");
                    let input: Value = item
                        .get("arguments")
                        .and_then(Value::as_str)
                        .and_then(|raw| serde_json::from_str(raw).ok())
                        .unwrap_or_else(|| json!({}));
                    content.push(json!({
                        "type": "tool_use",
                        "id": call_id,
                        "name": name,
                        "input": input
                    }));
                }
                _ => {}
            }
        }
    }

    if content.is_empty() {
        if let Some(text) = resp.get("output_text").and_then(Value::as_str) {
            content.push(json!({ "type": "text", "text": text }));
        }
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
        "type": "message",
        "role": "assistant",
        "model": model,
        "content": content,
        "stop_reason": if saw_tool_use { "tool_use" } else { "end_turn" },
        "stop_sequence": Value::Null,
        "usage": {
            "input_tokens": in_tok,
            "output_tokens": out_tok
        }
    })
}

pub struct ResponsesToAnthropicSseState {
    model: String,
    started: bool,
    block_open: bool,
    block_index: usize,
    saw_tool: bool,
}

impl ResponsesToAnthropicSseState {
    pub fn new(model: impl Into<String>) -> Self {
        Self {
            model: model.into(),
            started: false,
            block_open: false,
            block_index: 0,
            saw_tool: false,
        }
    }

    pub fn push_event(&mut self, event_name: &str, data: &Value) -> Vec<(String, Value)> {
        let mut out = Vec::new();

        if !self.started {
            self.started = true;
            let id = data
                .pointer("/response/id")
                .and_then(Value::as_str)
                .unwrap_or("msg_stream_1");
            out.push((
                "message_start".to_string(),
                json!({
                    "type": "message_start",
                    "message": {
                        "id": id,
                        "type": "message",
                        "role": "assistant",
                        "model": self.model,
                        "content": [],
                        "stop_reason": Value::Null,
                        "usage": { "input_tokens": 0, "output_tokens": 0 }
                    }
                }),
            ));
        }

        let effective_type = data
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or(event_name);

        match effective_type {
            "response.output_item.added" => {
                if let Some(item) = data.get("item") {
                    if item.get("type").and_then(Value::as_str) == Some("function_call") {
                        self.close_block_if_open(&mut out);
                        self.saw_tool = true;
                        let call_id = item.get("call_id").and_then(Value::as_str).unwrap_or("toolu_1");
                        let name = item.get("name").and_then(Value::as_str).unwrap_or("tool");
                        out.push((
                            "content_block_start".to_string(),
                            json!({
                                "type": "content_block_start",
                                "index": self.block_index,
                                "content_block": {
                                    "type": "tool_use",
                                    "id": call_id,
                                    "name": name,
                                    "input": {}
                                }
                            }),
                        ));
                        self.block_open = true;
                    }
                }
            }
            "response.output_text.delta" => {
                if !self.block_open {
                    out.push((
                        "content_block_start".to_string(),
                        json!({
                            "type": "content_block_start",
                            "index": self.block_index,
                            "content_block": { "type": "text", "text": "" }
                        }),
                    ));
                    self.block_open = true;
                }
                let delta = data.get("delta").and_then(Value::as_str).unwrap_or("");
                out.push((
                    "content_block_delta".to_string(),
                    json!({
                        "type": "content_block_delta",
                        "index": self.block_index,
                        "delta": { "type": "text_delta", "text": delta }
                    }),
                ));
            }
            "response.function_call_arguments.delta" => {
                let delta = data.get("delta").and_then(Value::as_str).unwrap_or("");
                out.push((
                    "content_block_delta".to_string(),
                    json!({
                        "type": "content_block_delta",
                        "index": self.block_index,
                        "delta": { "type": "input_json_delta", "partial_json": delta }
                    }),
                ));
            }
            "response.output_item.done" => {
                self.close_block_if_open(&mut out);
            }
            "response.completed" => {
                self.close_block_if_open(&mut out);
                let out_tok = data
                    .pointer("/response/usage/output_tokens")
                    .and_then(Value::as_u64)
                    .unwrap_or(0);
                out.push((
                    "message_delta".to_string(),
                    json!({
                        "type": "message_delta",
                        "delta": {
                            "stop_reason": if self.saw_tool { "tool_use" } else { "end_turn" },
                            "stop_sequence": Value::Null
                        },
                        "usage": { "output_tokens": out_tok }
                    }),
                ));
                out.push(("message_stop".to_string(), json!({ "type": "message_stop" })));
            }
            _ => {}
        }

        out
    }

    fn close_block_if_open(&mut self, out: &mut Vec<(String, Value)>) {
        if self.block_open {
            out.push((
                "content_block_stop".to_string(),
                json!({
                    "type": "content_block_stop",
                    "index": self.block_index
                }),
            ));
            self.block_open = false;
            self.block_index += 1;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn translates_anthropic_request_and_responses_sse() {
        let req = json!({
            "model": "gpt-5",
            "system": "Be concise",
            "max_tokens": 1024,
            "messages": [{ "role": "user", "content": "Hi" }],
            "tools": [{ "name": "read_file", "description": "Read", "input_schema": { "type": "object" } }]
        });
        let translated = anthropic_request_to_responses(&req);
        assert_eq!(translated["instructions"], "Be concise");
        assert_eq!(translated["tools"][0]["type"], "function");

        let mut sse = ResponsesToAnthropicSseState::new("gpt-5");
        let ev1 = sse.push_event("response.output_text.delta", &json!({ "type": "response.output_text.delta", "delta": "Hello" }));
        assert_eq!(ev1[0].0, "message_start");
        assert_eq!(ev1[1].0, "content_block_start");
        assert_eq!(ev1[2].0, "content_block_delta");
        let ev2 = sse.push_event("response.completed", &json!({ "type": "response.completed", "response": { "usage": { "output_tokens": 3 } } }));
        assert_eq!(ev2.last().unwrap().0, "message_stop");
    }

    #[test]
    fn translates_anthropic_image_and_tool_result_image_to_responses() {
        let req = json!({
            "model": "gpt-5",
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "image",
                            "source": {
                                "type": "base64",
                                "media_type": "image/png",
                                "data": "iVBORw0KGgo="
                            }
                        },
                        { "type": "text", "text": "What color?" }
                    ]
                },
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "tool_result",
                            "tool_use_id": "call_1",
                            "content": [
                                { "type": "text", "text": "Screenshot" },
                                {
                                    "type": "image",
                                    "source": { "type": "url", "url": "https://example.com/a.png" }
                                }
                            ]
                        }
                    ]
                }
            ]
        });
        let translated = anthropic_request_to_responses(&req);
        let msg_parts = translated["input"][0]["content"].as_array().unwrap();
        assert_eq!(msg_parts[0]["type"], "input_image");
        assert_eq!(msg_parts[0]["image_url"], "data:image/png;base64,iVBORw0KGgo=");
        assert_eq!(msg_parts[1]["type"], "input_text");
        assert_eq!(msg_parts[1]["text"], "What color?");

        let tool_out = translated["input"][1]["output"].as_array().unwrap();
        assert_eq!(tool_out[0]["type"], "input_text");
        assert_eq!(tool_out[1]["type"], "input_image");
        assert_eq!(tool_out[1]["image_url"], "https://example.com/a.png");
    }
}
