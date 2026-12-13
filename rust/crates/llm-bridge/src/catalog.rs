use std::collections::HashMap;
use std::sync::OnceLock;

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
    #[serde(default)]
    pub effort_levels: Vec<String>,
    #[serde(default)]
    pub default_effort: Option<String>,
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
    #[serde(default = "default_vendor")]
    pub vendor: String,
    #[serde(default = "default_modality")]
    pub modality: String,
    pub capabilities: ModelCapabilities,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderPreset {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub name_en: Option<String>,
    #[serde(default = "default_category")]
    pub category: String,
    pub wire_protocol: WireProtocol,
    pub default_base_url: String,
    #[serde(default)]
    pub docs_url: Option<String>,
    #[serde(default)]
    pub region_hint: Option<String>,
    #[serde(default = "default_brand_kind")]
    pub brand_kind: String,
    #[serde(default)]
    pub is_local: bool,
    #[serde(default = "default_true")]
    pub supports_sharing: bool,
    #[serde(default)]
    pub supports_fast_mode: bool,
    #[serde(default)]
    pub supports_subscription: bool,
    #[serde(default)]
    pub runtimes: HashMap<String, String>,
    #[serde(default)]
    pub models: Vec<ModelDescriptor>,
}

fn default_vendor() -> String {
    "OTHER".to_string()
}

fn default_modality() -> String {
    "chat".to_string()
}

fn default_category() -> String {
    "gateway".to_string()
}

fn default_brand_kind() -> String {
    "custom".to_string()
}

fn default_true() -> bool {
    true
}

static BUNDLED_CATALOG: OnceLock<Vec<ProviderPreset>> = OnceLock::new();

pub fn builtin_providers() -> Vec<ProviderPreset> {
    BUNDLED_CATALOG
        .get_or_init(|| {
            let raw = include_str!("../catalog/providers_catalog.json");
            serde_json::from_str::<Vec<ProviderPreset>>(raw)
                .expect("bundled built-in provider catalog JSON must remain valid")
        })
        .clone()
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
    fn catalog_contains_builtin_presets_and_magpie() {
        let providers = builtin_providers();
        assert!(providers.len() >= 70, "expected full 70-provider catalog, got {}", providers.len());
        let total_models: usize = providers.iter().map(|p| p.models.len()).sum();
        assert!(total_models >= 1900, "expected >= 1900 catalog models, got {total_models}");

        assert!(providers.iter().any(|p| p.id == "openai" && p.models.iter().any(|m| m.id.starts_with("gpt-6"))));
        assert!(providers.iter().any(|p| p.id == "anthropic"));
        assert!(providers.iter().any(|p| p.id == "google"));
        assert!(providers.iter().any(|p| p.id == "deepseek"));
        assert!(providers.iter().any(|p| p.id == "openrouter"));
        assert!(providers.iter().any(|p| p.id == "nous"));
        assert!(providers.iter().any(|p| p.id == "qwen-token-plan"));
        assert!(providers.iter().any(|p| p.id == "xiaomi-token-plan-ams"));
        assert!(providers.iter().any(|p| p.id == "groq" && p.docs_url.is_some()));
        assert!(providers.iter().any(|p| p.id == "amazon-bedrock" && p.docs_url.is_some()));
        assert!(providers.iter().any(|p| p.id == "ollama" && p.is_local));

        let magpie = providers.iter().find(|p| p.id == "magpie").expect("magpie preset must exist");
        assert!(magpie.is_local);
        assert!(magpie.default_base_url.contains("127.0.0.1:3425"));
        assert!(magpie.runtimes.contains_key("claude-code"));
    }
}
