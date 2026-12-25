use std::time::Duration;

use futures::future::join_all;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum LocalRuntimeKind {
    Ollama,
    LmStudio,
    LlamaCpp,
    Magpie,
    #[default]
    Remote,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalEndpoint {
    pub runtime: LocalRuntimeKind,
    pub base_url: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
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
    pub discovered_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub supplier_label: Option<String>,
    #[serde(default)]
    pub opaque_model_id: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_window: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_output_tokens: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub supports_vision: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub supports_tools: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub supports_reasoning: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub supported_efforts: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub native_protocol: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub input_cost_per_mtok: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output_cost_per_mtok: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cache_read_cost_per_mtok: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cache_write_cost_per_mtok: Option<f64>,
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

fn normalize_endpoint_url(raw: &str, default_scheme_http: bool) -> Option<String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return None;
    }
    let with_scheme = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else if default_scheme_http {
        format!("http://{trimmed}")
    } else {
        return None;
    };

    if let Some((scheme, rest)) = with_scheme.split_once("://") {
        if let Some(suffix) = rest.strip_prefix("0.0.0.0") {
            return Some(format!("{scheme}://127.0.0.1{suffix}"));
        }
        if let Some(suffix) = rest.strip_prefix("[::]") {
            return Some(format!("{scheme}://127.0.0.1{suffix}"));
        }
    }

    Some(with_scheme)
}

pub fn default_local_endpoints_with<F>(env_lookup: F, in_container: bool) -> Vec<LocalEndpoint>
where
    F: Fn(&str) -> Option<String>,
{
    let mut endpoints: Vec<LocalEndpoint> = Vec::new();
    let mut push_unique = |runtime: LocalRuntimeKind, raw: &str| {
        if let Some(url) = normalize_endpoint_url(raw, true) {
            if !endpoints.iter().any(|e| e.base_url == url) {
                endpoints.push(LocalEndpoint {
                    runtime,
                    base_url: url,
                });
            }
        }
    };

    if let Some(v) = env_lookup("MATEONE_MAGPIE_BASE_URL") {
        push_unique(LocalRuntimeKind::Magpie, &v);
    }
    if let Some(v) = env_lookup("MATEONE_OLLAMA_BASE_URL").or_else(|| env_lookup("OLLAMA_HOST")) {
        push_unique(LocalRuntimeKind::Ollama, &v);
    }
    if let Some(v) = env_lookup("MATEONE_LMSTUDIO_BASE_URL") {
        push_unique(LocalRuntimeKind::LmStudio, &v);
    }
    if let Some(v) = env_lookup("MATEONE_LLAMACPP_BASE_URL") {
        push_unique(LocalRuntimeKind::LlamaCpp, &v);
    }

    push_unique(LocalRuntimeKind::Magpie, "http://127.0.0.1:3425");
    push_unique(LocalRuntimeKind::Ollama, "http://127.0.0.1:11434");
    push_unique(LocalRuntimeKind::LmStudio, "http://127.0.0.1:1234");
    push_unique(LocalRuntimeKind::LlamaCpp, "http://127.0.0.1:8088");

    let env_container = env_lookup("MATEONE_IN_CONTAINER")
        .is_some_and(|v| matches!(v.trim(), "1" | "true" | "yes"));
    let bind_all = env_lookup("MATEONE_BIND_HOST").is_some_and(|v| v.trim() == "0.0.0.0");
    if in_container || env_container || bind_all {
        push_unique(LocalRuntimeKind::Ollama, "http://ollama:11434");
        push_unique(LocalRuntimeKind::Ollama, "http://host.docker.internal:11434");
        push_unique(LocalRuntimeKind::LmStudio, "http://host.docker.internal:1234");
        push_unique(LocalRuntimeKind::Magpie, "http://host.docker.internal:3425");
    }

    endpoints
}

pub fn default_local_endpoints() -> Vec<LocalEndpoint> {
    let in_container = std::path::Path::new("/.dockerenv").exists();
    default_local_endpoints_with(|k| std::env::var(k).ok(), in_container)
}

pub fn extract_supplier_label(
    magpie_label: Option<&str>,
    discovered_name: Option<&str>,
    owned_by: Option<&str>,
) -> Option<String> {
    if let Some(label) = magpie_label.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(name) = discovered_name.map(str::trim).filter(|s| !s.is_empty()) {
            let prefix = format!("{name} · ");
            if let Some(rest) = label.strip_prefix(&prefix) {
                let clean = rest.trim();
                if !clean.is_empty() {
                    return Some(clean.to_string());
                }
            }
        }
        if let Some((_, rest)) = label.split_once(" · ") {
            let clean = rest.trim();
            if !clean.is_empty() {
                return Some(clean.to_string());
            }
        }
    }
    owned_by
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

fn parse_per_tok_to_mtok(val: Option<&Value>) -> Option<f64> {
    let raw = val?;
    let n = match raw {
        Value::Number(num) => num.as_f64(),
        Value::String(s) => s.trim().parse::<f64>().ok(),
        _ => None,
    }?;
    if !n.is_finite() || n < 0.0 {
        return None;
    }
    Some((n * 1_000_000.0 * 10_000.0).round() / 10_000.0)
}

fn infer_magpie_native_protocol(id: &str, m: &Value) -> String {
    if let Some(native_api) = m
        .get("native_api")
        .or_else(|| m.get("nativeApi"))
        .and_then(Value::as_str)
    {
        match native_api {
            "anthropic-messages" | "anthropic" => return "anthropic".to_string(),
            "openai-responses" | "responses" => return "openai-responses".to_string(),
            "openai-completions" | "openai-chat" => return "openai-chat".to_string(),
            _ => {}
        }
    }
    for key in ["native_endpoints", "supported_endpoints"] {
        if let Some(endpoints) = m.get(key).and_then(Value::as_array) {
            let strs: Vec<&str> = endpoints.iter().filter_map(Value::as_str).collect();
            if strs.iter().any(|ep| *ep == "/responses" || *ep == "/v1/responses") {
                return "openai-responses".to_string();
            }
            if strs.iter().any(|ep| *ep == "/messages" || *ep == "/v1/messages") {
                return "anthropic".to_string();
            }
            if strs
                .iter()
                .any(|ep| *ep == "/chat/completions" || *ep == "/v1/chat/completions")
            {
                return "openai-chat".to_string();
            }
        }
    }
    let low = id.to_ascii_lowercase();
    let tail = low.rsplit('/').next().unwrap_or(&low);
    if tail.starts_with("claude") || tail.contains("-claude-") || low.contains("anthropic/") {
        "anthropic".to_string()
    } else if tail.starts_with("gpt-")
        || tail.contains("-gpt-")
        || tail.starts_with("o1")
        || tail.starts_with("o3")
        || tail.starts_with("o4")
        || tail.contains("codex")
    {
        "openai-responses".to_string()
    } else {
        "openai-chat".to_string()
    }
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
                ..DiscoveredModel::default()
            })
        })
        .collect()
}

pub fn parse_openai_models(
    raw: &Value,
    runtime: LocalRuntimeKind,
    base_url: &str,
) -> Vec<DiscoveredModel> {
    let arr: &[Value] = if let Some(a) = raw.as_array() {
        a
    } else if let Some(a) = raw.get("data").and_then(Value::as_array) {
        a
    } else if let Some(a) = raw.get("models").and_then(Value::as_array) {
        a
    } else {
        return Vec::new();
    };
    let is_magpie_catalog = runtime == LocalRuntimeKind::Magpie
        || arr.iter().any(|m| {
            m.get("magpie_label")
                .and_then(Value::as_str)
                .map(str::trim)
                .is_some_and(|s| !s.is_empty())
        });
    let effective_runtime = if is_magpie_catalog {
        LocalRuntimeKind::Magpie
    } else {
        runtime
    };
    arr.iter()
        .filter_map(|m| {
            let id = m.get("id").and_then(Value::as_str)?;
            let owned_by = m.get("owned_by").and_then(Value::as_str).map(ToString::to_string);
            let magpie_label = m.get("magpie_label").and_then(Value::as_str).map(ToString::to_string);
            let raw_name = m
                .get("display_name")
                .or_else(|| m.get("name"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToString::to_string);
            let is_magpie = is_magpie_catalog || magpie_label.is_some();
            let clean_from_magpie = magpie_label
                .as_deref()
                .and_then(|lbl| {
                    lbl.split_once(" · ")
                        .map(|(left, _)| left.trim())
                        .or_else(|| lbl.strip_suffix(" via Magpie").map(str::trim))
                })
                .filter(|s| !s.is_empty())
                .map(ToString::to_string);
            let discovered_name = raw_name.clone().or_else(|| clean_from_magpie.clone());
            let display_name = discovered_name.clone().unwrap_or_else(|| id.to_string());
            let supplier_label = if is_magpie {
                extract_supplier_label(
                    magpie_label.as_deref(),
                    raw_name.as_deref(),
                    owned_by.as_deref(),
                )
            } else {
                None
            };
            let context_window = m
                .get("context_window")
                .or_else(|| m.get("context_length"))
                .or_else(|| m.get("max_input_tokens"))
                .or_else(|| m.pointer("/limit/context"))
                .and_then(Value::as_u64)
                .and_then(|n| u32::try_from(n).ok());
            let max_output_tokens = m
                .get("max_output_tokens")
                .or_else(|| m.pointer("/limit/output"))
                .and_then(Value::as_u64)
                .and_then(|n| u32::try_from(n).ok());
            let supports_vision = m
                .get("supports_image_input")
                .and_then(Value::as_bool)
                .or_else(|| m.pointer("/capabilities/vision").and_then(Value::as_bool))
                .or_else(|| {
                    m.pointer("/modalities/input")
                        .and_then(Value::as_array)
                        .map(|arr| arr.iter().any(|v| v.as_str() == Some("image")))
                });
            let supports_tools = m
                .get("supported_parameters")
                .and_then(Value::as_array)
                .map(|arr| arr.iter().any(|v| v.as_str() == Some("tools")))
                .or_else(|| {
                    m.pointer("/capabilities/trained_for_tool_use")
                        .and_then(Value::as_bool)
                });
            let supported_efforts = m
                .pointer("/reasoning/supported_efforts")
                .or_else(|| m.pointer("/reasoning/supportedEfforts"))
                .or_else(|| m.get("supported_efforts"))
                .or_else(|| m.get("reasoning_levels"))
                .or_else(|| m.get("supported_reasoning_levels"))
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|item| {
                            item.as_str()
                                .or_else(|| item.get("effort").and_then(Value::as_str))
                                .or_else(|| item.get("value").and_then(Value::as_str))
                        })
                        .filter(|s| *s != "none" && !s.is_empty())
                        .map(ToString::to_string)
                        .collect::<Vec<_>>()
                })
                .filter(|v| !v.is_empty());
            let supports_reasoning = m
                .pointer("/reasoning/required")
                .and_then(Value::as_bool)
                .or_else(|| m.get("reasoning").and_then(Value::as_bool))
                .or_else(|| supported_efforts.as_ref().map(|e| !e.is_empty()));
            let pricing = m.get("pricing").and_then(Value::as_object);
            let input_cost_per_mtok = pricing.and_then(|p| {
                parse_per_tok_to_mtok(p.get("prompt").or_else(|| p.get("input")))
            });
            let output_cost_per_mtok = pricing.and_then(|p| {
                parse_per_tok_to_mtok(p.get("completion").or_else(|| p.get("output")))
            });
            let cache_read_cost_per_mtok =
                pricing.and_then(|p| parse_per_tok_to_mtok(p.get("input_cache_read")));
            let cache_write_cost_per_mtok =
                pricing.and_then(|p| parse_per_tok_to_mtok(p.get("input_cache_write")));
            let native_protocol = is_magpie.then(|| infer_magpie_native_protocol(id, m));

            Some(DiscoveredModel {
                id: id.to_string(),
                display_name,
                runtime: effective_runtime,
                base_url: base_url.trim_end_matches('/').to_string(),
                size_bytes: None,
                parameter_size: None,
                owned_by,
                magpie_label,
                discovered_name,
                supplier_label,
                opaque_model_id: is_magpie,
                context_window,
                max_output_tokens,
                supports_vision,
                supports_tools,
                supports_reasoning,
                supported_efforts,
                native_protocol,
                input_cost_per_mtok,
                output_cost_per_mtok,
                cache_read_cost_per_mtok,
                cache_write_cost_per_mtok,
            })
        })
        .collect()
}

pub fn apply_ollama_show_metadata(model: &mut DiscoveredModel, show: &Value) {
    if let Some(info) = show.get("model_info").and_then(Value::as_object) {
        for (k, v) in info {
            if k.ends_with(".context_length") || k == "context_length" {
                if let Some(n) = v.as_u64().and_then(|u| u32::try_from(u).ok()) {
                    model.context_window = Some(n);
                    break;
                }
            }
        }
    }
    if let Some(caps) = show.get("capabilities").and_then(Value::as_array) {
        let cap_strs: Vec<&str> = caps.iter().filter_map(Value::as_str).collect();
        if cap_strs.contains(&"vision") {
            model.supports_vision = Some(true);
        }
        if cap_strs.contains(&"tools") {
            model.supports_tools = Some(true);
        }
        if cap_strs.contains(&"thinking") {
            model.supports_reasoning = Some(true);
        }
    }
}

async fn enrich_ollama_models(
    http: &reqwest::Client,
    base: &str,
    mut models: Vec<DiscoveredModel>,
) -> Vec<DiscoveredModel> {
    let show_url = format!("{base}/api/show");
    let futs = models.iter().take(12).map(|m| {
        let url = show_url.clone();
        let name = m.id.clone();
        async move {
            let resp = http
                .post(&url)
                .timeout(Duration::from_millis(800))
                .json(&json!({ "name": name }))
                .send()
                .await
                .ok()?;
            if !resp.status().is_success() {
                return None;
            }
            resp.json::<Value>().await.ok()
        }
    });
    let details = join_all(futs).await;
    for (idx, detail_opt) in details.into_iter().enumerate() {
        if let Some(detail) = detail_opt {
            apply_ollama_show_metadata(&mut models[idx], &detail);
        }
    }
    models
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
            .timeout(Duration::from_millis(2500))
            .send()
            .await;

        match resp {
            Ok(r) if r.status().is_success() => {
                let parsed = r.json::<Value>().await.unwrap_or_else(|_| json!({}));
                let found = match ep.runtime {
                    LocalRuntimeKind::Ollama => {
                        let initial = parse_ollama_tags(&parsed, base);
                        enrich_ollama_models(http, base, initial).await
                    }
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
                let mut reachable = false;
                if ep.runtime == LocalRuntimeKind::Magpie {
                    if let Ok(hello_resp) = http
                        .get(format!("{base}/api/hello"))
                        .timeout(Duration::from_millis(1200))
                        .send()
                        .await
                    {
                        if hello_resp.status().is_success() {
                            if let Ok(v) = hello_resp.json::<Value>().await {
                                reachable = v.get("name").and_then(Value::as_str) == Some("magpie");
                            }
                        }
                    }
                }
                let status = EndpointProbeStatus {
                    runtime: ep.runtime,
                    base_url: base.to_string(),
                    reachable,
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

fn is_bridge_placeholder_model(raw: &str) -> bool {
    let lower = raw.trim().to_ascii_lowercase();
    lower.is_empty()
        || matches!(
            lower.as_str(),
            "auto" | "bridge-auto" | "default" | "kimi-for-coding" | "__kimi_env_model__"
        )
}

pub(crate) fn select_local_chat_model(
    models: &[DiscoveredModel],
    requested_model: Option<&str>,
) -> Option<DiscoveredModel> {
    if let Some(req_id) = requested_model
        .map(str::trim)
        .filter(|s| !is_bridge_placeholder_model(s))
    {
        if let Some(exact) = models.iter().find(|m| m.id == req_id) {
            return Some(exact.clone());
        }
        let req_bare = req_id.rsplit('/').next().unwrap_or(req_id);
        if !req_bare.is_empty() {
            if let Some(bare_match) = models.iter().find(|m| {
                let m_bare = m.id.rsplit('/').next().unwrap_or(&m.id);
                m_bare.eq_ignore_ascii_case(req_bare)
            }) {
                return Some(bare_match.clone());
            }
        }
    }

    let chat_candidates: Vec<&DiscoveredModel> = models
        .iter()
        .filter(|m| !m.id.to_ascii_lowercase().contains("embed"))
        .collect();

    // Prefer fast frontier Magpie models over slow local Ollama when both are available
    let magpie_candidates: Vec<&DiscoveredModel> = chat_candidates
        .iter()
        .copied()
        .filter(|m| m.runtime == LocalRuntimeKind::Magpie)
        .collect();
    if !magpie_candidates.is_empty() {
        return magpie_candidates
            .iter()
            .find(|m| {
                let lower = m.id.to_ascii_lowercase();
                lower.contains("sol")
                    || lower.contains("sonnet")
                    || lower.contains("flash")
                    || lower.contains("mini")
                    || lower.contains("terra")
            })
            .copied()
            .or_else(|| magpie_candidates.first().copied())
            .cloned();
    }

    // Fallback to local runtimes (Ollama / LM Studio / llama.cpp) when Magpie is absent
    chat_candidates
        .iter()
        .find(|m| {
            let lower = m.id.to_ascii_lowercase();
            lower.contains("gemma") || lower.contains("qwen") || lower.contains("llama")
        })
        .copied()
        .or_else(|| chat_candidates.first().copied())
        .or_else(|| models.first())
        .cloned()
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
        assert_eq!(mp_found[0].display_name, "GPT-6.2");
        assert_eq!(mp_found[0].supplier_label.as_deref(), Some("openai"));
        assert_eq!(mp_found[0].native_protocol.as_deref(), Some("openai-responses"));
        assert!(mp_found[0].opaque_model_id);
        assert_eq!(mp_found[0].owned_by.as_deref(), Some("openai"));
        assert_eq!(mp_found[0].context_window, Some(272000));

        let rich_magpie = json!({
            "data": [
                {
                    "id": "sup-a/claude-sonnet-4-6",
                    "owned_by": "sup-a",
                    "display_name": "Sonnet 4.6",
                    "magpie_label": "Sonnet 4.6 · Supplier A",
                    "context_window": 200000,
                    "max_output_tokens": 16384,
                    "supported_parameters": ["tools"],
                    "supports_image_input": true,
                    "pricing": { "prompt": "0.000003", "completion": "0.000015" }
                }
            ]
        });
        let rich = parse_openai_models(&rich_magpie, LocalRuntimeKind::Magpie, "http://127.0.0.1:3425");
        assert_eq!(rich[0].display_name, "Sonnet 4.6");
        assert_eq!(rich[0].supplier_label.as_deref(), Some("Supplier A"));
        assert_eq!(rich[0].native_protocol.as_deref(), Some("anthropic"));
        assert_eq!(rich[0].input_cost_per_mtok, Some(3.0));
        assert_eq!(rich[0].output_cost_per_mtok, Some(15.0));
        assert_eq!(rich[0].supports_vision, Some(true));
        assert_eq!(rich[0].supports_tools, Some(true));

        let mut ol = found[0].clone();
        apply_ollama_show_metadata(
            &mut ol,
            &json!({
                "model_info": { "qwen3.context_length": 65536 },
                "capabilities": ["completion", "tools", "thinking"]
            }),
        );
        assert_eq!(ol.context_window, Some(65536));
        assert_eq!(ol.supports_tools, Some(true));
        assert_eq!(ol.supports_reasoning, Some(true));
    }

    #[test]
    fn builds_normalized_fallback_embeddings() {
        let inputs = normalize_embedding_inputs(&json!({ "input": ["hello", "world"] }));
        let resp = build_local_fallback_embeddings("text-embedding-local", &inputs);
        assert_eq!(resp["data"].as_array().unwrap().len(), 2);
        assert_eq!(resp["data"][0]["embedding"].as_array().unwrap().len(), 8);
    }

    #[test]
    fn magpie_list_promotion_and_multi_supplier_models_work() {
        let custom_magpie = json!({
            "data": [
                {
                    "id": "one/deepseek-v4.1-flash",
                    "display_name": "DeepSeek V4.1 Flash",
                    "owned_by": "one",
                    "magpie_label": "DeepSeek V4.1 Flash · Supplier A",
                    "limit": { "context": 131072, "output": 16384 },
                    "pricing": { "prompt": "0.0000003", "completion": "0.0000012" }
                },
                {
                    "id": "two/deepseek-v4.1-flash",
                    "display_name": "DeepSeek V4.1 Flash",
                    "owned_by": "two",
                    "magpie_label": "DeepSeek V4.1 Flash · Supplier B"
                },
                {
                    "id": "custom-unlabeled/qwen3-max",
                    "display_name": "Qwen3 Max",
                    "owned_by": "alibaba",
                    "native_endpoints": ["/v1/responses"],
                    "reasoning": true,
                    "supported_reasoning_levels": [{ "effort": "low" }, { "effort": "high" }]
                }
            ]
        });
        let found = parse_openai_models(&custom_magpie, LocalRuntimeKind::Remote, "http://127.0.0.1:4425");
        assert_eq!(found.len(), 3);
        for item in &found {
            assert_eq!(item.runtime, LocalRuntimeKind::Magpie);
            assert!(item.opaque_model_id);
        }
        assert_eq!(found[0].id, "one/deepseek-v4.1-flash");
        assert_eq!(found[0].supplier_label.as_deref(), Some("Supplier A"));
        assert_eq!(found[0].context_window, Some(131072));
        assert_eq!(found[0].max_output_tokens, Some(16384));
        assert_eq!(found[0].native_protocol.as_deref(), Some("openai-chat"));
        assert_eq!(found[1].id, "two/deepseek-v4.1-flash");
        assert_eq!(found[1].supplier_label.as_deref(), Some("Supplier B"));
        assert_eq!(found[2].id, "custom-unlabeled/qwen3-max");
        assert_eq!(found[2].supplier_label.as_deref(), Some("alibaba"));
        assert_eq!(found[2].native_protocol.as_deref(), Some("openai-responses"));
        assert_eq!(found[2].supports_reasoning, Some(true));
        assert_eq!(
            found[2].supported_efforts.as_deref(),
            Some(&["low".to_string(), "high".to_string()][..])
        );
    }

    #[test]
    fn default_local_endpoints_honors_env_and_container_host_fallback() {
        let bare = default_local_endpoints_with(|_| None, false);
        assert_eq!(bare.len(), 4);
        assert!(bare.iter().any(|e| e.base_url == "http://127.0.0.1:11434"));

        let container = default_local_endpoints_with(
            |k| match k {
                "MATEONE_OLLAMA_BASE_URL" => Some("ollama:11434/".to_string()),
                _ => None,
            },
            true,
        );
        assert_eq!(container[0].runtime, LocalRuntimeKind::Ollama);
        assert_eq!(container[0].base_url, "http://ollama:11434");
        assert!(container
            .iter()
            .any(|e| e.base_url == "http://host.docker.internal:11434"));
        assert!(container
            .iter()
            .any(|e| e.base_url == "http://host.docker.internal:1234"));

        let bind_all_ollama = default_local_endpoints_with(
            |k| match k {
                "OLLAMA_HOST" => Some("0.0.0.0:11434".to_string()),
                _ => None,
            },
            true,
        );
        assert_eq!(bind_all_ollama[0].base_url, "http://127.0.0.1:11434");
        assert!(bind_all_ollama
            .iter()
            .any(|e| e.base_url == "http://ollama:11434"));
    }

    #[test]
    fn select_local_chat_model_prefers_magpie_and_honors_exact_match() {
        let ollama_qwen = DiscoveredModel {
            id: "qwen3.5:9b".to_string(),
            display_name: "Qwen 3.5 9B".to_string(),
            runtime: LocalRuntimeKind::Ollama,
            base_url: "http://127.0.0.1:11434".to_string(),
            ..DiscoveredModel::default()
        };
        let magpie_astra = DiscoveredModel {
            id: "codex/gpt-6.3-astra".to_string(),
            display_name: "GPT-6.3 Astra".to_string(),
            runtime: LocalRuntimeKind::Magpie,
            base_url: "http://127.0.0.1:3425".to_string(),
            ..DiscoveredModel::default()
        };
        let magpie_sol = DiscoveredModel {
            id: "codex/gpt-6.2-sol".to_string(),
            display_name: "GPT-6.2 Sol".to_string(),
            runtime: LocalRuntimeKind::Magpie,
            base_url: "http://127.0.0.1:3425".to_string(),
            ..DiscoveredModel::default()
        };
        let mixed = vec![ollama_qwen.clone(), magpie_astra, magpie_sol];

        // Exact request still wins
        assert_eq!(
            select_local_chat_model(&mixed, Some("qwen3.5:9b")).map(|m| m.id),
            Some("qwen3.5:9b".to_string())
        );
        // Unmatched CLI aliases and None prefer balanced fast Magpie model over local Ollama
        for alias in [Some("kimi-for-coding"), Some("claude-sonnet-4"), Some("auto"), None] {
            assert_eq!(
                select_local_chat_model(&mixed, alias).map(|m| m.id),
                Some("codex/gpt-6.2-sol".to_string())
            );
        }
        // Fallback to local Ollama when Magpie is absent
        assert_eq!(
            select_local_chat_model(&[ollama_qwen], Some("kimi-for-coding")).map(|m| m.id),
            Some("qwen3.5:9b".to_string())
        );
    }
}
