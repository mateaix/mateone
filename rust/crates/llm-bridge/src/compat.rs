use serde_json::Value;

/// Anthropic compatibility proxy normalizer:
/// Strips Anthropic-only request fields (`cache_control`, `thinking`, `betas`, `context_management`)
/// when routing Anthropic-formatted SDK requests to non-Anthropic gateways.
pub fn strip_anthropic_only_fields(payload: &mut Value, target_is_anthropic: bool, supports_thinking: bool) {
    if target_is_anthropic {
        return;
    }
    let Some(obj) = payload.as_object_mut() else {
        return;
    };

    obj.remove("betas");
    obj.remove("context_management");
    obj.remove("metadata");
    if !supports_thinking {
        obj.remove("thinking");
    }

    if let Some(system) = obj.get_mut("system").and_then(|v| v.as_array_mut()) {
        for block in system.iter_mut() {
            if let Some(bobj) = block.as_object_mut() {
                bobj.remove("cache_control");
            }
        }
    }

    if let Some(messages) = obj.get_mut("messages").and_then(|v| v.as_array_mut()) {
        for msg in messages.iter_mut() {
            if let Some(content) = msg.get_mut("content").and_then(|v| v.as_array_mut()) {
                for block in content.iter_mut() {
                    if let Some(bobj) = block.as_object_mut() {
                        bobj.remove("cache_control");
                    }
                }
            }
        }
    }

    if let Some(tools) = obj.get_mut("tools").and_then(|v| v.as_array_mut()) {
        for tool in tools.iter_mut() {
            if let Some(tobj) = tool.as_object_mut() {
                tobj.remove("cache_control");
            }
        }
    }
}

pub fn is_deepseek_model_id(model: &str) -> bool {
    let lower = model.trim().to_ascii_lowercase();
    if lower == "deepseek" {
        return true;
    }
    lower.split(['/', '-', '_', '.']).any(|seg| seg == "deepseek")
}

/// Sanitizes unsupported `custom` tool definitions when targeting DeepSeek V4 models
/// (only `"apply_patch"` is preserved among custom tools; standard `function` tools stay intact).
pub fn sanitize_deepseek_v4_custom_tools(payload: &mut Value) {
    let Some(obj) = payload.as_object_mut() else {
        return;
    };
    let Some(model) = obj.get("model").and_then(Value::as_str) else {
        return;
    };
    if !is_deepseek_model_id(model) {
        return;
    }
    let Some(raw_tools) = obj.get("tools").and_then(Value::as_array) else {
        return;
    };

    let mut changed = false;
    let mut kept = Vec::with_capacity(raw_tools.len());
    for tool in raw_tools {
        let custom_name = tool.as_str().or_else(|| {
            let t_obj = tool.as_object()?;
            if t_obj.get("type").and_then(Value::as_str) == Some("custom") {
                t_obj.get("name").and_then(Value::as_str)
            } else {
                None
            }
        });
        if let Some(name) = custom_name {
            if name != "apply_patch" {
                changed = true;
                continue;
            }
        }
        kept.push(tool.clone());
    }

    if !changed {
        return;
    }

    if kept.is_empty() {
        obj.remove("tools");
        obj.remove("tool_choice");
        obj.remove("parallel_tool_calls");
    } else {
        let removed_choice = obj
            .get("tool_choice")
            .and_then(Value::as_object)
            .and_then(|tc| {
                if tc.get("type").and_then(Value::as_str) == Some("custom") {
                    tc.get("name").and_then(Value::as_str)
                } else {
                    None
                }
            })
            .is_some_and(|chosen| {
                !kept.iter().any(|t| {
                    t.as_str() == Some(chosen)
                        || t.get("name").and_then(Value::as_str) == Some(chosen)
                })
            });
        if removed_choice {
            obj.insert("tool_choice".to_string(), Value::String("auto".to_string()));
        }
        obj.insert("tools".to_string(), Value::Array(kept));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn strips_cache_control_and_thinking_for_non_anthropic_targets() {
        let mut req = json!({
            "model": "deepseek-chat",
            "betas": ["interleaved-thinking-2025-05-14"],
            "thinking": { "type": "enabled", "budget_tokens": 4096 },
            "system": [{ "type": "text", "text": "hi", "cache_control": { "type": "ephemeral" } }],
            "messages": [{
                "role": "user",
                "content": [{ "type": "text", "text": "hello", "cache_control": { "type": "ephemeral" } }]
            }]
        });
        strip_anthropic_only_fields(&mut req, false, false);
        assert!(req.get("betas").is_none());
        assert!(req.get("thinking").is_none());
        assert!(req["system"][0].get("cache_control").is_none());
        assert!(req["messages"][0]["content"][0].get("cache_control").is_none());
    }

    #[test]
    fn sanitizes_deepseek_v4_unsupported_custom_tools() {
        assert!(is_deepseek_model_id("deepseek-v4-flash"));
        assert!(is_deepseek_model_id("deepseek/deepseek-v4-pro"));
        assert!(!is_deepseek_model_id("claude-sonnet-4-6"));

        let mut req = json!({
            "model": "deepseek/deepseek-v4-pro",
            "tool_choice": { "type": "custom", "name": "web_search_beta" },
            "tools": [
                { "type": "custom", "name": "apply_patch" },
                { "type": "custom", "name": "web_search_beta" },
                { "type": "function", "name": "bash" }
            ]
        });
        sanitize_deepseek_v4_custom_tools(&mut req);
        let tools = req["tools"].as_array().unwrap();
        assert_eq!(tools.len(), 2);
        assert_eq!(tools[0]["name"], "apply_patch");
        assert_eq!(tools[1]["name"], "bash");
        assert_eq!(req["tool_choice"], "auto");

        let mut empty_req = json!({
            "model": "deepseek-v4-flash",
            "tool_choice": { "type": "custom", "name": "removed_tool" },
            "parallel_tool_calls": true,
            "tools": [{ "type": "custom", "name": "removed_tool" }]
        });
        sanitize_deepseek_v4_custom_tools(&mut empty_req);
        assert!(empty_req.get("tools").is_none());
        assert!(empty_req.get("tool_choice").is_none());
        assert!(empty_req.get("parallel_tool_calls").is_none());
    }
}
