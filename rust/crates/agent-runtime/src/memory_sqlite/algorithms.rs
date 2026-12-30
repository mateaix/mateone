use std::collections::{HashMap, HashSet};

use super::types::{
    HybridRetrieveHit, HybridRetrieveResponse, MemoryEdgeRecord, MemoryEntryRecord,
};

const DAY_MS: f64 = 86_400_000.0;

#[inline]
pub fn compute_actr_from_fields(
    last_ref_ms: i64,
    half_life_days: f64,
    verified_count: i64,
    access_count: i64,
    importance: i32,
    pinned: bool,
    now_ms: i64,
) -> f64 {
    let age_days = ((now_ms - last_ref_ms).max(0) as f64) / DAY_MS;
    let half_life = half_life_days.clamp(7.0, 365.0);
    let decay = 0.5_f64.powf(age_days / half_life);

    let reinforcements =
        (verified_count.max(0) as f64) * 1.5 + (access_count.max(0) as f64) * 0.35;
    let freq_boost = (1.0 + reinforcements).ln() * 0.14;
    let imp_boost = (importance.clamp(1, 10) as f64 / 10.0) * 0.18;
    let pin_boost = if pinned { 0.22 } else { 0.0 };

    (decay * 0.52 + freq_boost + imp_boost + pin_boost).clamp(0.05, 1.0)
}

/// ACT-R inspired base-level activation combining recency decay, verification reinforcement,
/// importance, and pinned immunity. Returns a normalized value in [0.05, 1.0].
pub fn compute_actr_activation(entry: &MemoryEntryRecord, now_ms: i64) -> f64 {
    let last_ref_ms = entry
        .last_accessed_at
        .unwrap_or(entry.updated_at)
        .max(entry.created_at);
    compute_actr_from_fields(
        last_ref_ms,
        entry.half_life_days,
        entry.verified_count,
        entry.access_count,
        entry.importance,
        entry.pinned,
        now_ms,
    )
}

#[inline]
pub fn compute_beta_utility_from_counts(helped_count: i64, injected_count: i64) -> f64 {
    let alpha0 = 2.0;
    let beta0 = 1.0;
    let h = helped_count.max(0) as f64;
    let n = injected_count.max(helped_count).max(0) as f64;
    ((alpha0 + h) / (alpha0 + beta0 + n)).clamp(0.05, 0.99)
}

/// Beta-Bernoulli utility estimate with an optimistic prior Beta(2, 1) so newly created notes
/// get explored and unhelpful notes naturally decay out of top context.
pub fn compute_beta_utility(entry: &MemoryEntryRecord) -> f64 {
    compute_beta_utility_from_counts(entry.helped_count, entry.injected_count)
}

/// Zero-allocation dense damped Personalized PageRank with early convergence exit.
/// Normalized to [0.0, 1.0] against the maximum score.
pub fn compute_ppr(
    node_ids: &[String],
    edges: &[MemoryEdgeRecord],
    seed_ids: &[String],
) -> HashMap<String, f64> {
    let n = node_ids.len();
    let mut result = HashMap::new();
    if n == 0 || seed_ids.is_empty() {
        return result;
    }

    let mut id_to_idx: HashMap<&str, usize> = HashMap::with_capacity(n);
    for (idx, id) in node_ids.iter().enumerate() {
        id_to_idx.insert(id.as_str(), idx);
    }

    let mut valid_seeds: Vec<usize> = Vec::with_capacity(seed_ids.len());
    let mut seen_seeds: HashSet<usize> = HashSet::new();
    for s in seed_ids {
        if let Some(&idx) = id_to_idx.get(s.as_str()) {
            if seen_seeds.insert(idx) {
                valid_seeds.push(idx);
            }
        }
    }
    if valid_seeds.is_empty() {
        return result;
    }

    // Build undirected adjacency and pre-normalize transition weights once
    let mut raw_adj: Vec<Vec<(usize, f64)>> = vec![Vec::new(); n];
    for e in edges {
        if let (Some(&u), Some(&v)) = (
            id_to_idx.get(e.source_id.as_str()),
            id_to_idx.get(e.target_id.as_str()),
        ) {
            if u == v {
                continue;
            }
            let w = e.weight.clamp(0.1, 10.0);
            raw_adj[u].push((v, w));
            raw_adj[v].push((u, w));
        }
    }

    let adj: Vec<Vec<(usize, f64)>> = raw_adj
        .into_iter()
        .map(|mut nbrs| {
            let total_w: f64 = nbrs.iter().map(|(_, w)| *w).sum();
            if total_w > 0.0 {
                for (_, w) in &mut nbrs {
                    *w /= total_w;
                }
            }
            nbrs
        })
        .collect();

    let seed_mass = 1.0 / (valid_seeds.len() as f64);
    let mut scores = vec![0.0_f64; n];
    let mut next = vec![0.0_f64; n];
    for &idx in &valid_seeds {
        scores[idx] = seed_mass;
    }

    let alpha = 0.25;
    let teleport = 1.0 - alpha;
    for _ in 0..16 {
        next.fill(0.0);
        for &idx in &valid_seeds {
            next[idx] += alpha * seed_mass;
        }
        for u in 0..n {
            let u_score = scores[u];
            if u_score <= 1e-9 {
                continue;
            }
            for &(v, norm_w) in &adj[u] {
                next[v] += teleport * u_score * norm_w;
            }
        }
        let mut l1_delta = 0.0_f64;
        for i in 0..n {
            l1_delta += (next[i] - scores[i]).abs();
        }
        std::mem::swap(&mut scores, &mut next);
        if l1_delta < 1e-4 {
            break;
        }
    }

    let max_val = scores.iter().copied().fold(0.0_f64, f64::max);
    if max_val > 0.0 {
        result.reserve(n);
        for (idx, val) in scores.into_iter().enumerate() {
            if val > 0.0 {
                result.insert(node_ids[idx].clone(), ((val / max_val) * 1000.0).round() / 1000.0);
            }
        }
    }
    result
}

#[inline]
fn fnv1a_bytes(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

#[inline]
fn fnv1a_cjk_bigram(a: char, b: char) -> u64 {
    let mut buf = [0u8; 8];
    let la = a.encode_utf8(&mut buf[..4]).len();
    let lb = b.encode_utf8(&mut buf[la..]).len();
    fnv1a_bytes(&buf[..la + lb])
}

/// Compact pre-hashed sorted TF vector for zero-String O(|A| + |B|) cosine similarity.
#[derive(Debug, Clone)]
pub struct FeatureVec {
    terms: Vec<(u64, f64)>,
    norm: f64,
}

impl FeatureVec {
    pub fn from_text(text: &str) -> Self {
        Self::from_text_capped(text, usize::MAX)
    }

    /// Build a compact feature vector reading at most `max_chars` characters to keep huge notes fast.
    pub fn from_text_capped(text: &str, max_chars: usize) -> Self {
        let mut raw: Vec<(u64, f64)> = Vec::with_capacity(text.len().min(512) / 4 + 4);
        let mut scanned = 0usize;
        let mut tok_bytes: Vec<u8> = Vec::with_capacity(32);
        let mut tok_chars = 0usize;
        let mut prev_cjk: Option<char> = None;

        for ch in text.chars() {
            scanned += 1;
            if scanned > max_chars {
                break;
            }
            let lc = if ch.is_ascii() {
                ch.to_ascii_lowercase()
            } else {
                ch.to_lowercase().next().unwrap_or(ch)
            };

            if lc.is_alphanumeric() || lc == '_' {
                let mut buf = [0u8; 4];
                tok_bytes.extend_from_slice(lc.encode_utf8(&mut buf).as_bytes());
                tok_chars += 1;
            } else if !tok_bytes.is_empty() {
                if tok_chars >= 2 {
                    raw.push((fnv1a_bytes(&tok_bytes), 1.5));
                }
                tok_bytes.clear();
                tok_chars = 0;
            }

            if !lc.is_whitespace() {
                if let Some(prev) = prev_cjk {
                    if (prev as u32) >= 0x4E00 || (lc as u32) >= 0x4E00 {
                        raw.push((fnv1a_cjk_bigram(prev, lc), 1.0));
                    }
                }
                prev_cjk = Some(lc);
            }
        }
        if tok_chars >= 2 && !tok_bytes.is_empty() {
            raw.push((fnv1a_bytes(&tok_bytes), 1.5));
        }

        if raw.is_empty() {
            return Self {
                terms: Vec::new(),
                norm: 0.0,
            };
        }

        raw.sort_unstable_by_key(|(h, _)| *h);
        let mut terms: Vec<(u64, f64)> = Vec::with_capacity(raw.len());
        for (h, w) in raw {
            if let Some(last) = terms.last_mut() {
                if last.0 == h {
                    last.1 += w;
                    continue;
                }
            }
            terms.push((h, w));
        }
        let norm = terms.iter().map(|(_, w)| w * w).sum::<f64>().sqrt();
        Self { terms, norm }
    }

    pub fn is_empty(&self) -> bool {
        self.norm <= 0.0 || self.terms.is_empty()
    }

    pub fn cosine(&self, other: &Self) -> f64 {
        if self.norm <= 0.0 || other.norm <= 0.0 {
            return 0.0;
        }
        let mut i = 0usize;
        let mut j = 0usize;
        let mut dot = 0.0_f64;
        while i < self.terms.len() && j < other.terms.len() {
            let (ha, wa) = self.terms[i];
            let (hb, wb) = other.terms[j];
            if ha == hb {
                dot += wa * wb;
                i += 1;
                j += 1;
            } else if ha < hb {
                i += 1;
            } else {
                j += 1;
            }
        }
        (dot / (self.norm * other.norm)).clamp(0.0, 1.0)
    }
}

/// Fast CJK + Latin character-bigram / word-token TF cosine similarity.
pub fn text_cosine_similarity(a: &str, b: &str) -> f64 {
    let va = FeatureVec::from_text(a);
    let vb = FeatureVec::from_text(b);
    va.cosine(&vb)
}

#[derive(Debug, Clone)]
pub struct CandidateScore {
    pub entry: MemoryEntryRecord,
    pub bm25_score: f64,
    pub semantic_score: f64,
    pub ppr_score: f64,
    pub actr_activation: f64,
    pub beta_utility: f64,
    pub total_score: f64,
    pub snippet: String,
}

/// O(M · K) incremental MMR greedy re-ranking with precomputed FeatureVecs,
/// followed by progressive L1/L0/dropped budget packing.
pub fn mmr_rerank_and_pack(
    mut candidates: Vec<CandidateScore>,
    mmr_lambda: f64,
    budget_bytes: usize,
    limit: usize,
) -> HybridRetrieveResponse {
    let lambda = mmr_lambda.clamp(0.2, 1.0);
    let budget = budget_bytes.clamp(1024, 32_768);
    let target_k = limit.clamp(1, 50);

    // Pre-truncate candidate pool to keep MMR bounded at high note counts
    candidates.sort_by(|a, b| {
        b.total_score
            .partial_cmp(&a.total_score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let top_m = (target_k * 4).clamp(32, 120);
    candidates.truncate(top_m);

    let m = candidates.len();
    let vecs: Vec<FeatureVec> = candidates
        .iter()
        .map(|c| {
            FeatureVec::from_text_capped(
                &format!("{} {}", c.entry.title, c.entry.summary),
                512,
            )
        })
        .collect();
    let mut picked = vec![false; m];
    let mut max_sim = vec![0.0_f64; m];
    let mut ordered_indices: Vec<usize> = Vec::with_capacity(m.min(target_k));

    for _ in 0..m.min(target_k) {
        let mut best_idx: Option<usize> = None;
        let mut best_mmr = f64::NEG_INFINITY;
        for idx in 0..m {
            if picked[idx] {
                continue;
            }
            let mmr = lambda * candidates[idx].total_score - (1.0 - lambda) * max_sim[idx];
            if mmr > best_mmr {
                best_mmr = mmr;
                best_idx = Some(idx);
            }
        }
        let Some(chosen) = best_idx else {
            break;
        };
        picked[chosen] = true;
        ordered_indices.push(chosen);

        let chosen_vec = &vecs[chosen];
        let chosen_type = candidates[chosen].entry.entity_type.as_str();
        for idx in 0..m {
            if picked[idx] {
                continue;
            }
            let text_sim = vecs[idx].cosine(chosen_vec);
            let type_penalty =
                if candidates[idx].entry.entity_type == chosen_type && chosen_type != "note" {
                    0.15
                } else {
                    0.0
                };
            let sim = (text_sim + type_penalty).min(1.0);
            if sim > max_sim[idx] {
                max_sim[idx] = sim;
            }
        }
    }

    let mut used_bytes = 0usize;
    let mut packed_l1 = 0usize;
    let mut packed_l0 = 0usize;
    let mut dropped = 0usize;
    let mut hits = Vec::with_capacity(ordered_indices.len());
    let mut l1_blocks = Vec::new();
    let mut l0_lines = Vec::new();

    for idx in ordered_indices {
        let cand = candidates[idx].clone();
        let l1_text = format!(
            "### [[{}]] {} ({})\n> {}\n{}\n",
            cand.entry.id,
            cand.entry.title,
            cand.entry.entity_type,
            cand.entry.summary,
            cand.entry.content.trim()
        );
        let l1_bytes = l1_text.len();
        let l0_line = format!(
            "- [[{}]] **{}** (`{}`) — {}\n",
            cand.entry.id, cand.entry.title, cand.entry.entity_type, cand.entry.summary
        );
        let l0_bytes = l0_line.len();

        let (tier, est_bytes) = if packed_l1 < 3 && used_bytes + l1_bytes <= budget {
            used_bytes += l1_bytes;
            packed_l1 += 1;
            l1_blocks.push(l1_text);
            ("L1".to_string(), l1_bytes)
        } else if used_bytes + l0_bytes <= budget {
            used_bytes += l0_bytes;
            packed_l0 += 1;
            l0_lines.push(l0_line);
            ("L0".to_string(), l0_bytes)
        } else {
            dropped += 1;
            ("dropped".to_string(), 0usize)
        };

        hits.push(HybridRetrieveHit {
            entry: cand.entry,
            bm25_score: round3(cand.bm25_score),
            semantic_score: round3(cand.semantic_score),
            ppr_score: round3(cand.ppr_score),
            actr_activation: round3(cand.actr_activation),
            beta_utility: round3(cand.beta_utility),
            total_score: round3(cand.total_score),
            tier,
            estimated_bytes: est_bytes,
            snippet: cand.snippet,
        });
    }

    let mut context_markdown = String::new();
    if !l1_blocks.is_empty() {
        context_markdown.push_str("## L1 Relevant Vault Knowledge\n\n");
        context_markdown.push_str(&l1_blocks.join("\n"));
    }
    if !l0_lines.is_empty() {
        if !context_markdown.is_empty() {
            context_markdown.push('\n');
        }
        context_markdown.push_str("## L0 Linked Index Cards (read on demand)\n");
        context_markdown.push_str(&l0_lines.join(""));
    }

    HybridRetrieveResponse {
        hits,
        packed_l1_count: packed_l1,
        packed_l0_count: packed_l0,
        dropped_count: dropped,
        used_bytes,
        budget_bytes: budget,
        context_markdown,
    }
}

#[inline]
fn round3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}
