use serde_json::{json, Value};

pub fn responses_request_to_chat(req: &Value) -> Value {
    let model = req.get("model").and_then(Value::as_str).unwrap_or("deepseek-chat");
    let stream = req.get("stream").and_then(Value::as_bool).unwrap_or(false);

    let mut messages = Vec::new();
    if let Some(inst) = req.get("instructions").and_then(Value::as_str) {
        messages.push(json!({ "role": "system", "content": inst }));
    }

    match req.get("input") {
        Some(Value::String(s)) => {
            messages.push(json!({ "role": "user", "content": s }));
        }
        Some(Value::Array(items)) => {
            for item in items {
                match item.get("type").and_then(Value::as_str) {
                    Some("function_call") => {
                        let call_id = item.get("call_id").and_then(Value::as_str).unwrap_or("call_0");
                        let name = item.get("name").and_then(Value::as_str).unwrap_or("tool");
                        let args = item.get("arguments").and_then(Value::as_str).unwrap_or("{}");
                        messages.push(json!({
                            "role": "assistant",
                            "content": Value::Null,
                            "tool_calls": [{
                                "id": call_id,
                                "type": "function",
                                "function": { "name": name, "arguments": args }
                            }]
                        }));
                    }
                    Some("function_call_output") => {
                        let call_id = item.get("call_id").and_then(Value::as_str).unwrap_or("call_0");
                        let output = item.get("output").and_then(Value::as_str).unwrap_or("");
                        messages.push(json!({
                            "role": "tool",
                            "tool_call_id": call_id,
                            "content": output
                        }));
                    }
                    _ => {
                        let role = item.get("role").and_then(Value::as_str).unwrap_or("user");
                        let content = match item.get("content") {
                            Some(Value::String(s)) => Value::String(s.clone()),
                            Some(Value::Array(parts)) => {
                                let has_image = parts
                                    .iter()
                                    .any(|p| p.get("type").and_then(Value::as_str) == Some("input_image"));
                                if has_image {
                                    let mut chat_parts = Vec::new();
                                    for p in parts {
                                        match p.get("type").and_then(Value::as_str) {
                                            Some("input_image") => {
                                                let url = p.get("image_url").and_then(|v| {
                                                    v.as_str().or_else(|| v.get("url").and_then(Value::as_str))
                                                });
                                                if let Some(u) = url {
                                                    if !u.is_empty() {
                                                        chat_parts.push(json!({
                                                            "type": "image_url",
                                                            "image_url": { "url": u }
                                                        }));
                                                    }
                                                }
                                            }
                                            Some("input_text") | Some("output_text") | Some("text") | None => {
                                                if let Some(t) = p.get("text").and_then(Value::as_str) {
                                                    if !t.is_empty() {
                                                        chat_parts.push(json!({
                                                            "type": "text",
                                                            "text": t
                                                        }));
                                                    }
                                                }
                                            }
                                            _ => {}
                                        }
                                    }
                                    Value::Array(chat_parts)
                                } else {
                                    Value::String(
                                        parts
                                            .iter()
                                            .filter_map(|p| p.get("text").and_then(Value::as_str))
                                            .collect::<Vec<_>>()
                                            .join("\n"),
                                    )
                                }
                            }
                            _ => Value::String(String::new()),
                        };
                        messages.push(json!({ "role": role, "content": content }));
                    }
                }
            }
        }
        _ => {}
    }

    let mut out = json!({
        "model": model,
        "messages": messages,
        "stream": stream
    });

    if let Some(max_tok) = req.get("max_output_tokens") {
        out["max_tokens"] = max_tok.clone();
    }
    if let Some(tools) = req.get("tools").and_then(Value::as_array) {
        let converted: Vec<Value> = tools
            .iter()
            .filter_map(|t| {
                let name = t.get("name").and_then(Value::as_str)?;
                Some(json!({
                    "type": "function",
                    "function": {
                        "name": name,
                        "description": t.get("description").and_then(Value::as_str).unwrap_or(""),
                        "parameters": t.get("parameters").cloned().unwrap_or_else(|| json!({"type": "object", "properties": {}}))
                    }
                }))
            })
            .collect();
        if !converted.is_empty() {
            out["tools"] = Value::Array(converted);
        }
    }
    out
}

pub fn chat_response_to_responses(resp: &Value) -> Value {
    let id = resp
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or("resp_chat_1");
    let model = resp
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("deepseek-chat");

    let mut output = Vec::new();
    if let Some(msg) = resp.pointer("/choices/0/message") {
        if let Some(content) = msg.get("content").and_then(Value::as_str) {
            if !content.is_empty() {
                output.push(json!({
                    "type": "message",
                    "role": "assistant",
                    "content": [{ "type": "output_text", "text": content }]
                }));
            }
        }
        if let Some(tool_calls) = msg.get("tool_calls").and_then(Value::as_array) {
            for tc in tool_calls {
                let call_id = tc.get("id").and_then(Value::as_str).unwrap_or("call_0");
                let name = tc.pointer("/function/name").and_then(Value::as_str).unwrap_or("tool");
                let args = tc.pointer("/function/arguments").and_then(Value::as_str).unwrap_or("{}");
                output.push(json!({
                    "type": "function_call",
                    "call_id": call_id,
                    "name": name,
                    "arguments": args
                }));
            }
        }
    }

    let in_tok = resp.pointer("/usage/prompt_tokens").and_then(Value::as_u64).unwrap_or(0);
    let out_tok = resp.pointer("/usage/completion_tokens").and_then(Value::as_u64).unwrap_or(0);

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

pub struct ChatToResponsesSseState {
    started: bool,
    model: String,
}

impl ChatToResponsesSseState {
    pub fn new(model: impl Into<String>) -> Self {
        Self {
            started: false,
            model: model.into(),
        }
    }

    pub fn push_chunk(&mut self, data: &Value) -> Vec<(String, Value)> {
        let mut out = Vec::new();
        if !self.started {
            self.started = true;
            out.push((
                "response.created".to_string(),
                json!({
                    "type": "response.created",
                    "response": {
                        "id": data.get("id").and_then(Value::as_str).unwrap_or("resp_chat_stream"),
                        "object": "response",
                        "status": "in_progress",
                        "model": self.model
                    }
                }),
            ));
        }
        if let Some(delta) = data.pointer("/choices/0/delta/content").and_then(Value::as_str) {
            if !delta.is_empty() {
                out.push((
                    "response.output_text.delta".to_string(),
                    json!({
                        "type": "response.output_text.delta",
                        "delta": delta
                    }),
                ));
            }
        }
        if let Some(finish) = data.pointer("/choices/0/finish_reason").and_then(Value::as_str) {
            if !finish.is_empty() {
                out.push((
                    "response.completed".to_string(),
                    json!({
                        "type": "response.completed",
                        "response": {
                            "object": "response",
                            "status": "completed",
                            "model": self.model
                        }
                    }),
                ));
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn translates_responses_input_image_to_openai_chat_image_url() {
        let req = json!({
            "model": "gemma4:latest",
            "input": [
                {
                    "type": "message",
                    "role": "user",
                    "content": [
                        { "type": "input_text", "text": "Describe image" },
                        { "type": "input_image", "image_url": "data:image/png;base64,iVBORw0KGgo=" }
                    ]
                },
                {
                    "type": "message",
                    "role": "user",
                    "content": [
                        { "type": "input_text", "text": "Plain text turn" }
                    ]
                }
            ]
        });
        let out = responses_request_to_chat(&req);
        let mm = out["messages"][0]["content"].as_array().unwrap();
        assert_eq!(mm.len(), 2);
        assert_eq!(mm[0]["type"], "text");
        assert_eq!(mm[0]["text"], "Describe image");
        assert_eq!(mm[1]["type"], "image_url");
        assert_eq!(mm[1]["image_url"]["url"], "data:image/png;base64,iVBORw0KGgo=");
        assert_eq!(out["messages"][1]["content"], "Plain text turn");
    }
}
