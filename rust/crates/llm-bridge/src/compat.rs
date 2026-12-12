use serde_json::Value;

/// 1:1 parity with Cindy's `@cindy/anthropic-compat-proxy`:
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
}
