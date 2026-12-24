use std::collections::{HashMap, HashSet, VecDeque};

use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const DEFAULT_SEMANTIC_THRESHOLD: f64 = 0.92;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CacheLookupHit {
    pub cache_key: String,
    pub match_kind: String,
    pub similarity: f64,
    pub response: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct CacheStats {
    pub entries: usize,
    pub capacity: usize,
    pub hits: u64,
    pub semantic_hits: u64,
    pub misses: u64,
    pub evictions: u64,
}

fn split_prefix_and_user(norm: &str) -> (&str, &str) {
    if let Some(pos) = norm.rfind("user:") {
        let prefix = norm[..pos].trim_end();
        let user = norm[pos..].trim_start();
        if !prefix.is_empty() && !user.is_empty() {
            return (prefix, user);
        }
    }
    ("", norm)
}

#[derive(Debug, Clone)]
struct CacheEntry {
    key: String,
    model: String,
    prefix: String,
    normalized_prompt: String,
    trigrams: HashSet<String>,
    response: Value,
    expires_at_ms: i64,
}

struct CacheInner {
    map: HashMap<String, CacheEntry>,
    order: VecDeque<String>,
    hits: u64,
    semantic_hits: u64,
    misses: u64,
    evictions: u64,
}

pub fn normalize_prompt(input: &str) -> String {
    input
        .split_whitespace()
        .map(|tok| tok.to_ascii_lowercase())
        .collect::<Vec<_>>()
        .join(" ")
}

fn canonical_key(model: &str, normalized_prompt: &str, temperature_bucket: i32) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for byte in model.as_bytes() {
        h ^= u64::from(*byte);
        h = h.wrapping_mul(0x100000001b3);
    }
    h ^= u64::from(b':');
    h = h.wrapping_mul(0x100000001b3);
    for byte in normalized_prompt.as_bytes() {
        h ^= u64::from(*byte);
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{model}:t{temperature_bucket}:{h:016x}")
}

fn char_trigrams(text: &str) -> HashSet<String> {
    let chars: Vec<char> = text.chars().collect();
    if chars.len() < 3 {
        let mut s = HashSet::new();
        if !text.is_empty() {
            s.insert(text.to_string());
        }
        return s;
    }
    chars
        .windows(3)
        .map(|w| w.iter().collect::<String>())
        .collect()
}

fn jaccard(a: &HashSet<String>, b: &HashSet<String>) -> f64 {
    if a.is_empty() && b.is_empty() {
        return 1.0;
    }
    let inter = a.intersection(b).count();
    let union = a.len() + b.len() - inter;
    if union == 0 {
        0.0
    } else {
        inter as f64 / union as f64
    }
}

pub struct SemanticResponseCache {
    capacity: usize,
    ttl_ms: i64,
    semantic_threshold: f64,
    inner: RwLock<CacheInner>,
}

impl Default for SemanticResponseCache {
    fn default() -> Self {
        Self::new(512, 300_000, DEFAULT_SEMANTIC_THRESHOLD)
    }
}

impl SemanticResponseCache {
    pub fn new(capacity: usize, ttl_ms: i64, semantic_threshold: f64) -> Self {
        Self {
            capacity: capacity.max(1),
            ttl_ms: ttl_ms.max(1),
            semantic_threshold: semantic_threshold.clamp(0.5, 1.0),
            inner: RwLock::new(CacheInner {
                map: HashMap::new(),
                order: VecDeque::new(),
                hits: 0,
                semantic_hits: 0,
                misses: 0,
                evictions: 0,
            }),
        }
    }

    pub fn put(&self, model: &str, prompt: &str, temperature: f64, response: Value, now_ms: i64) -> String {
        let norm = normalize_prompt(prompt);
        let temp_bucket = (temperature * 100.0).round() as i32;
        let key = canonical_key(model, &norm, temp_bucket);
        let (prefix, user_part) = split_prefix_and_user(&norm);
        let entry = CacheEntry {
            key: key.clone(),
            model: model.to_string(),
            prefix: prefix.to_string(),
            trigrams: char_trigrams(user_part),
            normalized_prompt: norm,
            response,
            expires_at_ms: now_ms + self.ttl_ms,
        };

        let mut inner = self.inner.write();
        if !inner.map.contains_key(&key) {
            while inner.map.len() >= self.capacity {
                if let Some(oldest) = inner.order.pop_front() {
                    if inner.map.remove(&oldest).is_some() {
                        inner.evictions += 1;
                    }
                } else {
                    break;
                }
            }
            inner.order.push_back(key.clone());
        } else {
            inner.order.retain(|k| k != &key);
            inner.order.push_back(key.clone());
        }
        inner.map.insert(key.clone(), entry);
        key
    }

    pub fn peek(&self, model: &str, prompt: &str, temperature: f64, now_ms: i64) -> bool {
        let norm = normalize_prompt(prompt);
        let temp_bucket = (temperature * 100.0).round() as i32;
        let key = canonical_key(model, &norm, temp_bucket);
        let inner = self.inner.read();
        if let Some(entry) = inner.map.get(&key) {
            if entry.expires_at_ms > now_ms {
                return true;
            }
        }
        let (query_prefix, query_user) = split_prefix_and_user(&norm);
        let query_trigrams = char_trigrams(query_user);
        inner.map.values().any(|entry| {
            entry.expires_at_ms > now_ms
                && entry.model == model
                && entry.prefix == query_prefix
                && !entry.normalized_prompt.is_empty()
                && jaccard(&query_trigrams, &entry.trigrams) >= self.semantic_threshold
        })
    }

    pub fn get(&self, model: &str, prompt: &str, temperature: f64, now_ms: i64) -> Option<CacheLookupHit> {
        let norm = normalize_prompt(prompt);
        let temp_bucket = (temperature * 100.0).round() as i32;
        let key = canonical_key(model, &norm, temp_bucket);

        let mut inner = self.inner.write();
        // Evict expired
        let expired: Vec<String> = inner
            .map
            .iter()
            .filter(|(_, e)| e.expires_at_ms <= now_ms)
            .map(|(k, _)| k.clone())
            .collect();
        for ek in &expired {
            inner.map.remove(ek);
        }
        if !expired.is_empty() {
            let expired_set: HashSet<&str> = expired.iter().map(String::as_str).collect();
            inner.order.retain(|k| !expired_set.contains(k.as_str()));
        }

        if let Some(entry) = inner.map.get(&key).cloned() {
            inner.order.retain(|k| k != &key);
            inner.order.push_back(key.clone());
            inner.hits += 1;
            return Some(CacheLookupHit {
                cache_key: key,
                match_kind: "exact".to_string(),
                similarity: 1.0,
                response: entry.response,
            });
        }

        let (query_prefix, query_user) = split_prefix_and_user(&norm);
        let query_trigrams = char_trigrams(query_user);
        let mut best_match: Option<(String, f64, Value)> = None;
        for entry in inner.map.values() {
            if entry.model != model
                || entry.prefix != query_prefix
                || entry.normalized_prompt.is_empty()
            {
                continue;
            }
            let sim = jaccard(&query_trigrams, &entry.trigrams);
            if sim >= self.semantic_threshold
                && best_match.as_ref().is_none_or(|(_, best_sim, _)| sim > *best_sim)
            {
                best_match = Some((entry.key.clone(), sim, entry.response.clone()));
            }
        }

        if let Some((matched_key, sim, resp)) = best_match {
            inner.order.retain(|k| k != &matched_key);
            inner.order.push_back(matched_key.clone());
            inner.semantic_hits += 1;
            return Some(CacheLookupHit {
                cache_key: matched_key,
                match_kind: "semantic".to_string(),
                similarity: sim,
                response: resp,
            });
        }

        inner.misses += 1;
        None
    }

    pub fn stats(&self) -> CacheStats {
        let inner = self.inner.read();
        CacheStats {
            entries: inner.map.len(),
            capacity: self.capacity,
            hits: inner.hits,
            semantic_hits: inner.semantic_hits,
            misses: inner.misses,
            evictions: inner.evictions,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct PromptCacheAdviseRequest {
    pub provider: String,
    #[serde(default)]
    pub system_prompt: String,
    #[serde(default)]
    pub messages_preview: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PromptCacheAdvice {
    pub should_cache_prefix: bool,
    pub estimated_prefix_tokens: usize,
    pub provider_hint: String,
}

pub fn advise_prompt_caching(req: &PromptCacheAdviseRequest) -> PromptCacheAdvice {
    let prefix_chars = req.system_prompt.chars().count() + req.messages_preview.chars().count();
    let est_tokens = prefix_chars.div_ceil(4);
    let should_cache = est_tokens >= 1024;
    let lower = req.provider.to_ascii_lowercase();
    let hint = if !should_cache {
        "prefix below 1024-token cache minimum".to_string()
    } else if lower.contains("anthropic") {
        "anthropic: set cache_control={\"type\":\"ephemeral\"} on system & final tool blocks".to_string()
    } else if lower.contains("openai") {
        "openai: pass stable prompt_cache_key across turns sharing prefix".to_string()
    } else {
        "generic: keep static system instructions before dynamic user context".to_string()
    };

    PromptCacheAdvice {
        should_cache_prefix: should_cache,
        estimated_prefix_tokens: est_tokens,
        provider_hint: hint,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_semantic_ttl_and_lru_eviction_work() {
        let cache = SemanticResponseCache::new(2, 10_000, 0.85);
        cache.put(
            "gpt-5",
            "  Summarize the Rust architecture rules for MateOne  ",
            0.0,
            serde_json::json!({"answer": "ok"}),
            1_000,
        );

        let exact = cache
            .get(
                "gpt-5",
                "summarize the rust architecture rules for mateone",
                0.0,
                2_000,
            )
            .expect("exact canonical hit");
        assert_eq!(exact.match_kind, "exact");

        let semantic = cache
            .get(
                "gpt-5",
                "Summarize the Rust architecture rules for MateOne!",
                0.0,
                3_000,
            )
            .expect("semantic trigram hit");
        assert_eq!(semantic.match_kind, "semantic");
        assert!(semantic.similarity >= 0.85);

        // Exceed capacity=2 -> triggers eviction
        cache.put("gpt-5", "Prompt Alpha", 0.0, serde_json::json!({"a": 1}), 3_100);
        cache.put("gpt-5", "Prompt Beta", 0.0, serde_json::json!({"b": 2}), 3_200);
        let stats = cache.stats();
        assert_eq!(stats.entries, 2);
        assert_eq!(stats.evictions, 1);

        // TTL expiration
        assert!(cache.get("gpt-5", "Prompt Beta", 0.0, 20_000).is_none());
    }

    #[test]
    fn shared_long_system_prompt_never_causes_cross_task_semantic_collision() {
        let cache = SemanticResponseCache::new(16, 60_000, 0.92);
        let shared_sys = "system: You are a helpful scenario app designer emitting strict JSON schemas and guidelines. ".repeat(12);
        let email_prompt = format!("{shared_sys} user: 帮我做一个英文商务邮件润色应用");
        let sql_prompt = format!("{shared_sys} user: 做一个 SQL 数据库查询优化和慢日志排查应用");
        let contract_prompt = format!("{shared_sys} user: 帮我定制一个法务合同风险审查应用");

        cache.put("codex/gpt-6.2-sol", &email_prompt, 0.0, serde_json::json!({"app": "email"}), 1_000);

        // Completely different user tasks sharing the same long system prompt MUST miss
        assert!(cache.get("codex/gpt-6.2-sol", &sql_prompt, 0.0, 2_000).is_none());
        assert!(cache.get("codex/gpt-6.2-sol", &contract_prompt, 0.0, 2_100).is_none());
        // Exact repeat MUST still hit
        let exact = cache
            .get("codex/gpt-6.2-sol", &email_prompt, 0.0, 2_200)
            .expect("exact hit must still work");
        assert_eq!(exact.match_kind, "exact");
        assert_eq!(exact.response["app"], "email");
    }

    #[test]
    fn prompt_cache_advisor_detects_long_prefixes() {
        let short = advise_prompt_caching(&PromptCacheAdviseRequest {
            provider: "anthropic".to_string(),
            system_prompt: "You are concise.".to_string(),
            messages_preview: String::new(),
        });
        assert!(!short.should_cache_prefix);

        let long = advise_prompt_caching(&PromptCacheAdviseRequest {
            provider: "anthropic".to_string(),
            system_prompt: "word ".repeat(1100),
            messages_preview: String::new(),
        });
        assert!(long.should_cache_prefix);
        assert!(long.provider_hint.contains("ephemeral"));
    }
}
