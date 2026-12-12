use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum WireProtocol {
    Anthropic,
    OpenaiResponses,
    OpenaiChat,
    GoogleGenai,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelCapabilities {
    pub vision: bool,
    pub tool_use: bool,
    pub thinking: bool,
    pub effort_levels: Vec<String>,
    pub context_window: u32,
    pub max_output_tokens: u32,
    pub input_cost_per_mtok: f64,
    pub output_cost_per_mtok: f64,
    pub wire_protocol: WireProtocol,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelDescriptor {
    pub id: String,
    pub display_name: String,
    pub provider_id: String,
    pub capabilities: ModelCapabilities,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderPreset {
    pub id: String,
    pub name: String,
    pub wire_protocol: WireProtocol,
    pub default_base_url: String,
    pub is_local: bool,
    pub supports_sharing: bool,
    pub models: Vec<ModelDescriptor>,
}

fn model(
    id: &str,
    display_name: &str,
    provider_id: &str,
    wire_protocol: WireProtocol,
    vision: bool,
    thinking: bool,
    context_window: u32,
    max_output_tokens: u32,
    input_cost: f64,
    output_cost: f64,
) -> ModelDescriptor {
    let effort_levels = if thinking {
        vec!["low".into(), "medium".into(), "high".into()]
    } else {
        Vec::new()
    };
    ModelDescriptor {
        id: id.into(),
        display_name: display_name.into(),
        provider_id: provider_id.into(),
        capabilities: ModelCapabilities {
            vision,
            tool_use: true,
            thinking,
            effort_levels,
            context_window,
            max_output_tokens,
            input_cost_per_mtok: input_cost,
            output_cost_per_mtok: output_cost,
            wire_protocol,
        },
    }
}

pub fn builtin_providers() -> Vec<ProviderPreset> {
    vec![
        ProviderPreset {
            id: "anthropic".into(),
            name: "Anthropic".into(),
            wire_protocol: WireProtocol::Anthropic,
            default_base_url: "https://api.anthropic.com".into(),
            is_local: false,
            supports_sharing: true,
            models: vec![
                model("claude-sonnet-4-20250514", "Claude Sonnet 4", "anthropic", WireProtocol::Anthropic, true, true, 200_000, 16_384, 3.0, 15.0),
                model("claude-opus-4-20250514", "Claude Opus 4", "anthropic", WireProtocol::Anthropic, true, true, 200_000, 32_000, 15.0, 75.0),
                model("claude-haiku-4-5-20251001", "Claude Haiku 4.5", "anthropic", WireProtocol::Anthropic, true, true, 200_000, 8_192, 0.8, 4.0),
            ],
        },
        ProviderPreset {
            id: "openai".into(),
            name: "OpenAI".into(),
            wire_protocol: WireProtocol::OpenaiResponses,
            default_base_url: "https://api.openai.com/v1".into(),
            is_local: false,
            supports_sharing: true,
            models: vec![
                model("gpt-5", "GPT-5", "openai", WireProtocol::OpenaiResponses, true, true, 256_000, 32_768, 2.5, 10.0),
                model("gpt-4.1", "GPT-4.1", "openai", WireProtocol::OpenaiResponses, true, false, 1_000_000, 32_768, 2.0, 8.0),
            ],
        },
        ProviderPreset {
            id: "openai-codex".into(),
            name: "ChatGPT / Codex Subscription".into(),
            wire_protocol: WireProtocol::OpenaiResponses,
            default_base_url: "https://chatgpt.com/backend-api/codex".into(),
            is_local: false,
            supports_sharing: true,
            models: vec![
                model("gpt-5-codex", "GPT-5 Codex", "openai-codex", WireProtocol::OpenaiResponses, true, true, 256_000, 32_768, 0.0, 0.0),
            ],
        },
        ProviderPreset {
            id: "google-gemini".into(),
            name: "Google Gemini".into(),
            wire_protocol: WireProtocol::GoogleGenai,
            default_base_url: "https://generativelanguage.googleapis.com/v1beta".into(),
            is_local: false,
            supports_sharing: true,
            models: vec![
                model("gemini-2.5-pro", "Gemini 2.5 Pro", "google-gemini", WireProtocol::GoogleGenai, true, true, 1_048_576, 65_536, 1.25, 10.0),
                model("gemini-2.5-flash", "Gemini 2.5 Flash", "google-gemini", WireProtocol::GoogleGenai, true, true, 1_048_576, 65_536, 0.15, 0.6),
            ],
        },
        ProviderPreset {
            id: "deepseek".into(),
            name: "DeepSeek".into(),
            wire_protocol: WireProtocol::OpenaiChat,
            default_base_url: "https://api.deepseek.com/v1".into(),
            is_local: false,
            supports_sharing: true,
            models: vec![
                model("deepseek-chat", "DeepSeek V3", "deepseek", WireProtocol::OpenaiChat, false, false, 128_000, 8_192, 0.27, 1.1),
                model("deepseek-reasoner", "DeepSeek R1", "deepseek", WireProtocol::OpenaiChat, false, true, 128_000, 16_384, 0.55, 2.19),
            ],
        },
        ProviderPreset {
            id: "qwen".into(),
            name: "Alibaba Qwen / DashScope".into(),
            wire_protocol: WireProtocol::OpenaiChat,
            default_base_url: "https://dashscope.aliyuncs.com/compatible-mode/v1".into(),
            is_local: false,
            supports_sharing: true,
            models: vec![
                model("qwen3-coder-plus", "Qwen3 Coder Plus", "qwen", WireProtocol::OpenaiChat, false, true, 262_144, 16_384, 0.5, 2.0),
            ],
        },
        ProviderPreset {
            id: "xai".into(),
            name: "xAI Grok".into(),
            wire_protocol: WireProtocol::OpenaiResponses,
            default_base_url: "https://api.x.ai/v1".into(),
            is_local: false,
            supports_sharing: true,
            models: vec![
                model("grok-4", "Grok 4", "xai", WireProtocol::OpenaiResponses, true, true, 256_000, 32_768, 3.0, 15.0),
            ],
        },
        ProviderPreset {
            id: "ollama".into(),
            name: "Ollama (Local)".into(),
            wire_protocol: WireProtocol::OpenaiChat,
            default_base_url: "http://127.0.0.1:11434/v1".into(),
            is_local: true,
            supports_sharing: true,
            models: vec![
                model("qwen3-coder:32b", "Qwen3 Coder 32B", "ollama", WireProtocol::OpenaiChat, false, true, 131_072, 16_384, 0.0, 0.0),
            ],
        },
        ProviderPreset {
            id: "llama-cpp".into(),
            name: "llama.cpp Server (Local)".into(),
            wire_protocol: WireProtocol::OpenaiChat,
            default_base_url: "http://127.0.0.1:8088/v1".into(),
            is_local: true,
            supports_sharing: true,
            models: vec![
                model("local-gguf", "Local GGUF Model", "llama-cpp", WireProtocol::OpenaiChat, false, false, 65_536, 8_192, 0.0, 0.0),
            ],
        },
        ProviderPreset {
            id: "lm-studio".into(),
            name: "LM Studio (Local)".into(),
            wire_protocol: WireProtocol::OpenaiChat,
            default_base_url: "http://127.0.0.1:1234/v1".into(),
            is_local: true,
            supports_sharing: true,
            models: vec![
                model("lmstudio-local", "LM Studio Loaded Model", "lm-studio", WireProtocol::OpenaiChat, false, false, 65_536, 8_192, 0.0, 0.0),
            ],
        },
        ProviderPreset {
            id: "openrouter".into(),
            name: "OpenRouter".into(),
            wire_protocol: WireProtocol::OpenaiChat,
            default_base_url: "https://openrouter.ai/api/v1".into(),
            is_local: false,
            supports_sharing: true,
            models: vec![
                model("anthropic/claude-sonnet-4", "Claude Sonnet 4 (OpenRouter)", "openrouter", WireProtocol::OpenaiChat, true, true, 200_000, 16_384, 3.0, 15.0),
            ],
        },
        ProviderPreset {
            id: "custom".into(),
            name: "Custom BYOK Provider".into(),
            wire_protocol: WireProtocol::OpenaiChat,
            default_base_url: "https://api.example.com/v1".into(),
            is_local: false,
            supports_sharing: true,
            models: Vec::new(),
        },
    ]
}

pub fn all_builtin_models() -> Vec<ModelDescriptor> {
    builtin_providers()
        .into_iter()
        .flat_map(|p| p.models)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_contains_all_twelve_providers() {
        let providers = builtin_providers();
        assert_eq!(providers.len(), 12);
        assert!(providers.iter().any(|p| p.id == "anthropic"));
        assert!(providers.iter().any(|p| p.id == "openai-codex"));
        assert!(providers.iter().any(|p| p.id == "ollama" && p.is_local));
    }
}
