use std::time::Duration;

use futures::future::join_all;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum LocalRuntimeKind {
    Ollama,
    LmStudio,
    LlamaCpp,
    Magpie,
    Remote,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalEndpoint {
    pub runtime: LocalRuntimeKind,
    pub base_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredModel {
    pub id: String,
    pub display_name: String,
    pub runtime: LocalRuntimeKind,
    pub base_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parameter_size: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub owned_by: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub magpie_label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_window: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EndpointProbeStatus {
    pub runtime: LocalRuntimeKind,
    pub base_url: String,
    pub reachable: bool,
    pub model_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalDiscoveryReport {
    pub endpoints: Vec<EndpointProbeStatus>,
    pub models: Vec<DiscoveredModel>,
}

pub fn default_local_endpoints() -> Vec<LocalEndpoint> {
    vec![
        LocalEndpoint {
            runtime: LocalRuntimeKind::Magpie,
            base_url: "http://127.0.0.1:3425".into(),
        },
        LocalEndpoint {
            runtime: LocalRuntimeKind::Ollama,
            base_url: "http://127.0.0.1:11434".into(),
        },
        LocalEndpoint {
            runtime: LocalRuntimeKind::LmStudio,
            base_url: "http://127.0.0.1:1234".into(),
        },
        LocalEndpoint {
            runtime: LocalRuntimeKind::LlamaCpp,
            base_url: "http://127.0.0.1:8088".into(),
        },
    ]
}

pub fn parse_ollama_tags(raw: &Value, base_url: &str) -> Vec<DiscoveredModel> {
    let Some(arr) = raw.get("models").and_then(Value::as_array) else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|m| {
            let name = m.get("name").or_else(|| m.get("model")).and_then(Value::as_str)?;
            let size_bytes = m.get("size").and_then(Value::as_u64);
            let parameter_size = m
                .get("details")
                .and_then(|d| d.get("parameter_size"))
                .and_then(Value::as_str)
                .map(ToString::to_string);
            Some(DiscoveredModel {
                id: name.to_string(),
                display_name: name.to_string(),
                runtime: LocalRuntimeKind::Ollama,
                base_url: base_url.trim_end_matches('/').to_string(),
                size_bytes,
                parameter_size,
                owned_by: Some("ollama".into()),
                magpie_label: None,
                context_window: None,
            })
        })
        .collect()
}

pub fn parse_openai_models(
    raw: &Value,
    runtime: LocalRuntimeKind,
    base_url: &str,
) -> Vec<DiscoveredModel> {
    let Some(arr) = raw.get("data").and_then(Value::as_array) else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|m| {
            let id = m.get("id").and_then(Value::as_str)?;
            let owned_by = m.get("owned_by").and_then(Value::as_str).map(ToString::to_string);
            let magpie_label = m.get("magpie_label").and_then(Value::as_str).map(ToString::to_string);
            let display_name = magpie_label
                .clone()
                .or_else(|| m.get("display_name").or_else(|| m.get("name")).and_then(Value::as_str).map(ToString::to_string))
                .unwrap_or_else(|| id.to_string());
            let context_window = m
                .get("context_window")
                .or_else(|| m.get("context_length"))
                .and_then(Value::as_u64)
                .and_then(|n| u32::try_from(n).ok());
            Some(DiscoveredModel {
                id: id.to_string(),
                display_name,
                runtime,
                base_url: base_url.trim_end_matches('/').to_string(),
                size_bytes: None,
                parameter_size: None,
                owned_by,
                magpie_label,
                context_window,
            })
        })
        .collect()
}

pub async fn discover_local_models(
    http: &reqwest::Client,
    endpoints: &[LocalEndpoint],
) -> LocalDiscoveryReport {
    let probes = endpoints.iter().map(|ep| async move {
        let base = ep.base_url.trim_end_matches('/');
        let probe_url = match ep.runtime {
            LocalRuntimeKind::Ollama => format!("{base}/api/tags"),
            LocalRuntimeKind::LmStudio
            | LocalRuntimeKind::LlamaCpp
            | LocalRuntimeKind::Magpie
            | LocalRuntimeKind::Remote => format!("{base}/v1/models"),
        };

        let resp = http
            .get(&probe_url)
            .timeout(Duration::from_millis(300))
            .send()
            .await;

        match resp {
            Ok(r) if r.status().is_success() => {
                let parsed = r.json::<Value>().await.unwrap_or_else(|_| json!({}));
                let found = match ep.runtime {
                    LocalRuntimeKind::Ollama => parse_ollama_tags(&parsed, base),
                    LocalRuntimeKind::LmStudio
                    | LocalRuntimeKind::LlamaCpp
                    | LocalRuntimeKind::Magpie
                    | LocalRuntimeKind::Remote => parse_openai_models(&parsed, ep.runtime, base),
                };
                let status = EndpointProbeStatus {
                    runtime: ep.runtime,
                    base_url: base.to_string(),
                    reachable: true,
                    model_count: found.len(),
                };
                (status, found)
            }
            _ => {
                let status = EndpointProbeStatus {
                    runtime: ep.runtime,
                    base_url: base.to_string(),
                    reachable: false,
                    model_count: 0,
                };
                (status, Vec::new())
            }
        }
    });

    let results = join_all(probes).await;
    let mut statuses = Vec::with_capacity(endpoints.len());
    let mut models = Vec::new();
    for (status, found) in results {
        statuses.push(status);
        models.extend(found);
    }

    LocalDiscoveryReport {
        endpoints: statuses,
        models,
    }
}

/// Normalizes an OpenAI-compatible embedding payload (`input` string or array -> array of texts).
pub fn normalize_embedding_inputs(payload: &Value) -> Vec<String> {
    match payload.get("input") {
        Some(Value::String(s)) => vec![s.clone()],
        Some(Value::Array(arr)) => arr
            .iter()
            .filter_map(|v| v.as_str().map(ToString::to_string))
            .collect(),
        _ => Vec::new(),
    }
}

/// Deterministic hashed 8-dimensional unit-scaled fallback embedding when no upstream embedding server is targeted.
pub fn build_local_fallback_embeddings(model: &str, inputs: &[String]) -> Value {
    let data: Vec<Value> = inputs
        .iter()
        .enumerate()
        .map(|(idx, text)| {
            let mut vec = [0.0f64; 8];
            for (i, b) in text.as_bytes().iter().enumerate() {
                vec[i % 8] += (*b as f64) / 255.0;
            }
            let norm: f64 = vec.iter().map(|v| v * v).sum::<f64>().sqrt().max(1e-6);
            let normalized: Vec<f64> = vec.iter().map(|v| (v / norm * 10_000.0).round() / 10_000.0).collect();
            json!({
                "object": "embedding",
                "index": idx,
                "embedding": normalized
            })
        })
        .collect();

    let prompt_tokens: usize = inputs.iter().map(|s| (s.len() / 4).max(1)).sum();
    json!({
        "object": "list",
        "model": model,
        "data": data,
        "usage": {
            "prompt_tokens": prompt_tokens,
            "total_tokens": prompt_tokens
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ollama_tags_and_lmstudio_models() {
        let ollama = json!({
            "models": [
                {
                    "name": "qwen3-coder:32b",
                    "size": 19000000000u64,
                    "details": { "parameter_size": "32B" }
                }
            ]
        });
        let found = parse_ollama_tags(&ollama, "http://127.0.0.1:11434/");
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].id, "qwen3-coder:32b");
        assert_eq!(found[0].parameter_size.as_deref(), Some("32B"));

        let lm = json!({
            "data": [
                { "id": "deepseek-r1-distill-qwen-14b" }
            ]
        });
        let lm_found = parse_openai_models(&lm, LocalRuntimeKind::LmStudio, "http://127.0.0.1:1234");
        assert_eq!(lm_found.len(), 1);
        assert_eq!(lm_found[0].runtime, LocalRuntimeKind::LmStudio);

        let magpie = json!({
            "data": [
                {
                    "id": "magpie-gpt-6.2",
                    "owned_by": "openai",
                    "magpie_label": "GPT-6.2 via Magpie",
                    "context_window": 272000
                }
            ]
        });
        let mp_found = parse_openai_models(&magpie, LocalRuntimeKind::Magpie, "http://127.0.0.1:3425");
        assert_eq!(mp_found.len(), 1);
        assert_eq!(mp_found[0].runtime, LocalRuntimeKind::Magpie);
        assert_eq!(mp_found[0].display_name, "GPT-6.2 via Magpie");
        assert_eq!(mp_found[0].owned_by.as_deref(), Some("openai"));
        assert_eq!(mp_found[0].context_window, Some(272000));
    }

    #[test]
    fn builds_normalized_fallback_embeddings() {
        let inputs = normalize_embedding_inputs(&json!({ "input": ["hello", "world"] }));
        let resp = build_local_fallback_embeddings("text-embedding-local", &inputs);
        assert_eq!(resp["data"].as_array().unwrap().len(), 2);
        assert_eq!(resp["data"][0]["embedding"].as_array().unwrap().len(), 8);
    }
}
