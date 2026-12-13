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
static MODEL_RATES_PER_1K: OnceLock<HashMap<String, (f64, f64)>> = OnceLock::new();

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

pub fn lookup_model_rates_per_1k(model_id: &str) -> Option<(f64, f64)> {
    let key = model_id.trim().to_lowercase();
    if key.is_empty() {
        return None;
    }
    let rates = MODEL_RATES_PER_1K.get_or_init(|| {
        let mut map = HashMap::new();
        for provider in builtin_providers() {
            for model in provider.models {
                let in_mtok = model.capabilities.input_cost_per_mtok;
                let out_mtok = model.capabilities.output_cost_per_mtok;
                if in_mtok > 0.0 || out_mtok > 0.0 {
                    map.entry(model.id.trim().to_lowercase())
                        .or_insert((in_mtok / 1000.0, out_mtok / 1000.0));
                }
            }
        }
        map
    });
    if let Some(pair) = rates.get(&key) {
        return Some(*pair);
    }
    key.rsplit('/')
        .next()
        .and_then(|suffix| rates.get(suffix).copied())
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

        assert_eq!(lookup_model_rates_per_1k("claude-opus-5-5"), Some((0.004, 0.020)));
        assert_eq!(lookup_model_rates_per_1k("claude-sonnet-5-5"), Some((0.002, 0.010)));
        assert_eq!(lookup_model_rates_per_1k("gpt-6.3-astra"), Some((0.010, 0.050)));
        assert_eq!(lookup_model_rates_per_1k("sup-a/claude-opus-5-5"), Some((0.004, 0.020)));
    }
}
