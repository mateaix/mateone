use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::cache::CacheStats;
use crate::discovery::DiscoveredModel;

const DEFAULT_BASELINE_MODEL: &str = "claude-sonnet-5-5";
const ECONOMY_DEFAULT_MODEL: &str = "deepseek-v4-flash";
const ECONOMY_DEFAULT_PROVIDER: &str = "deepseek";
const MAX_DAILY_BUCKETS: usize = 14;
const MAX_RECENT_EVENTS: usize = 20;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AutopilotMode {
    #[default]
    Balanced,
    MaxSavings,
    PrivacyFirst,
    MaxQuality,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RouteTier {
    LocalFree,
    EconomyCloud,
    FrontierCloud,
    SemanticCache,
}

impl RouteTier {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::LocalFree => "local-free",
            Self::EconomyCloud => "economy-cloud",
            Self::FrontierCloud => "frontier-cloud",
            Self::SemanticCache => "semantic-cache",
        }
    }
}

fn default_warning_pct() -> f64 {
    80.0
}

fn default_true() -> bool {
    true
}

fn default_baseline_model() -> String {
    DEFAULT_BASELINE_MODEL.to_string()
}

fn default_monthly_budget() -> f64 {
    30.0
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BudgetHardAction {
    WarnOnly,
    #[default]
    Downgrade,
    BlockCloud,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CostAutopilotConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub mode: AutopilotMode,
    #[serde(default = "default_monthly_budget")]
    pub monthly_budget_usd: f64,
    #[serde(default = "default_warning_pct")]
    pub budget_warning_pct: f64,
    #[serde(default)]
    pub budget_hard_action: BudgetHardAction,
    #[serde(default = "default_true")]
    pub prefer_local_for_simple: bool,
    #[serde(default = "default_true")]
    pub privacy_pin_local: bool,
    #[serde(default = "default_true")]
    pub semantic_cache_enabled: bool,
    #[serde(default = "default_baseline_model")]
    pub baseline_model: String,
    #[serde(default)]
    pub enterprise_policy_source: Option<String>,
    #[serde(default)]
    pub enterprise_policy_synced_at_ms: Option<i64>,
}

impl Default for CostAutopilotConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            mode: AutopilotMode::Balanced,
            monthly_budget_usd: 30.0,
            budget_warning_pct: 80.0,
            budget_hard_action: BudgetHardAction::Downgrade,
            prefer_local_for_simple: true,
            privacy_pin_local: true,
            semantic_cache_enabled: true,
            baseline_model: DEFAULT_BASELINE_MODEL.to_string(),
            enterprise_policy_source: None,
            enterprise_policy_synced_at_ms: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutopilotDecideRequest {
    pub prompt: String,
    #[serde(default)]
    pub requested_model: Option<String>,
    #[serde(default)]
    pub requested_provider: Option<String>,
    #[serde(default)]
    pub has_tools: Option<bool>,
    #[serde(default)]
    pub has_images: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutopilotRouteDecision {
    pub recommended_model: String,
    pub recommended_provider: String,
    pub tier: RouteTier,
    pub reason: String,
    pub privacy_triggered: bool,
    pub privacy_signals: Vec<String>,
    pub complexity: String,
    pub estimated_actual_cost_usd: f64,
    pub estimated_baseline_cost_usd: f64,
    pub estimated_saved_usd: f64,
    pub would_override: bool,
    pub local_available: bool,
    #[serde(default)]
    pub budget_state: String,
    #[serde(default)]
    pub budget_enforced: bool,
    #[serde(default)]
    pub dlp_action: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordTurnRequest {
    pub model: String,
    #[serde(default)]
    pub provider: Option<String>,
    pub input_tokens: u64,
    pub output_tokens: u64,
    #[serde(default)]
    pub cache_hit: Option<bool>,
    #[serde(default)]
    pub privacy_routed: Option<bool>,
    #[serde(default)]
    pub tier: Option<String>,
    #[serde(default)]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutopilotEvent {
    pub id: String,
    pub timestamp_ms: i64,
    pub date: String,
    pub model: String,
    pub provider: String,
    pub tier: String,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub actual_cost_usd: f64,
    pub baseline_cost_usd: f64,
    pub saved_usd: f64,
    pub cache_hit: bool,
    pub privacy_routed: bool,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailySavingsBucket {
    pub date: String,
    pub actual_cost_usd: f64,
    pub baseline_cost_usd: f64,
    pub saved_usd: f64,
    pub turns: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutopilotLedger {
    #[serde(default)]
    pub config: CostAutopilotConfig,
    pub total_actual_usd: f64,
    pub total_baseline_usd: f64,
    pub total_saved_usd: f64,
    pub total_turns: u64,
    pub local_turns: u64,
    pub economy_turns: u64,
    pub frontier_turns: u64,
    pub cache_hit_turns: u64,
    pub privacy_pinned_turns: u64,
    #[serde(default)]
    pub budget_downgraded_turns: u64,
    #[serde(default)]
    pub dlp_protected_turns: u64,
    pub total_input_tokens: u64,
    pub total_output_tokens: u64,
    #[serde(default)]
    pub daily: Vec<DailySavingsBucket>,
    #[serde(default)]
    pub recent_events: Vec<AutopilotEvent>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutopilotCacheView {
    pub entries: usize,
    pub hits: u64,
    pub semantic_hits: u64,
    pub misses: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutopilotSummary {
    pub config: CostAutopilotConfig,
    pub total_actual_usd: f64,
    pub total_baseline_usd: f64,
    pub total_saved_usd: f64,
    pub savings_pct: f64,
    pub budget_used_pct: f64,
    pub budget_state: String,
    pub monthly_budget_remaining_usd: f64,
    pub total_turns: u64,
    pub local_turns: u64,
    pub economy_turns: u64,
    pub frontier_turns: u64,
    pub cache_hit_turns: u64,
    pub privacy_pinned_turns: u64,
    pub budget_downgraded_turns: u64,
    pub dlp_protected_turns: u64,
    pub cache_hit_rate_pct: f64,
    pub estimated_monthly_run_rate_usd: f64,
    pub estimated_monthly_savings_usd: f64,
    pub total_input_tokens: u64,
    pub total_output_tokens: u64,
    pub cache_stats: AutopilotCacheView,
    pub daily: Vec<DailySavingsBucket>,
    pub recent_events: Vec<AutopilotEvent>,
}

#[derive(Debug, Clone)]
pub struct CostAutopilotStore {
    path: PathBuf,
    ledger: Arc<RwLock<AutopilotLedger>>,
}

impl Default for CostAutopilotStore {
    fn default() -> Self {
        Self::new(default_autopilot_path())
    }
}

impl CostAutopilotStore {
    pub fn new(path: PathBuf) -> Self {
        let mut ledger = load_ledger(&path).unwrap_or_default();
        if ledger.config.baseline_model == "claude-sonnet-4-6" {
            ledger.config.baseline_model = DEFAULT_BASELINE_MODEL.to_string();
        }
        Self {
            path,
            ledger: Arc::new(RwLock::new(ledger)),
        }
    }

    pub fn config(&self) -> CostAutopilotConfig {
        self.ledger.read().config.clone()
    }

    pub fn update_config(&self, mut next: CostAutopilotConfig) -> CostAutopilotConfig {
        if !next.monthly_budget_usd.is_finite() || next.monthly_budget_usd < 0.0 {
            next.monthly_budget_usd = 0.0;
        }
        if !next.budget_warning_pct.is_finite() {
            next.budget_warning_pct = 80.0;
        } else {
            next.budget_warning_pct = next.budget_warning_pct.clamp(10.0, 99.0);
        }
        if next.baseline_model.trim().is_empty() {
            next.baseline_model = DEFAULT_BASELINE_MODEL.to_string();
        } else {
            next.baseline_model = next.baseline_model.trim().to_string();
        }
        {
            let mut guard = self.ledger.write();
            guard.config = next.clone();
            let _ = persist_ledger(&self.path, &guard);
        }
        next
    }

    pub fn budget_state(&self) -> (String, f64, f64) {
        let guard = self.ledger.read();
        let budget = guard.config.monthly_budget_usd.max(0.0);
        let used = guard.total_actual_usd.max(0.0);
        let state = compute_budget_state(used, budget, guard.config.budget_warning_pct);
        (state.to_string(), used, budget)
    }

    pub fn record_budget_downgrade(&self) {
        let mut guard = self.ledger.write();
        guard.budget_downgraded_turns += 1;
        let _ = persist_ledger(&self.path, &guard);
    }

    pub fn record_dlp_protected(&self) {
        let mut guard = self.ledger.write();
        guard.dlp_protected_turns += 1;
        let _ = persist_ledger(&self.path, &guard);
    }

    pub fn summary(&self, cache_stats: CacheStats) -> AutopilotSummary {
        let guard = self.ledger.read();
        let savings_pct = if guard.total_baseline_usd > 0.0 {
            ((guard.total_saved_usd / guard.total_baseline_usd) * 100.0).clamp(0.0, 100.0)
        } else {
            0.0
        };
        let budget = guard.config.monthly_budget_usd.max(0.0);
        let budget_used_pct = if budget > 0.0 {
            ((guard.total_actual_usd / budget) * 100.0).min(100.0)
        } else {
            0.0
        };
        let budget_state =
            compute_budget_state(guard.total_actual_usd, budget, guard.config.budget_warning_pct)
                .to_string();
        let remaining = (budget - guard.total_actual_usd).max(0.0);
        let total_cache_lookups = cache_stats.hits + cache_stats.semantic_hits + cache_stats.misses;
        let cache_hit_rate_pct = if total_cache_lookups > 0 {
            (((cache_stats.hits + cache_stats.semantic_hits) as f64 / total_cache_lookups as f64)
                * 100.0)
                .clamp(0.0, 100.0)
        } else if guard.total_turns > 0 && guard.cache_hit_turns > 0 {
            ((guard.cache_hit_turns as f64 / guard.total_turns as f64) * 100.0).clamp(0.0, 100.0)
        } else {
            0.0
        };
        let active_days = guard.daily.len().max(1) as f64;
        let est_monthly_run_rate = (guard.total_actual_usd / active_days) * 30.0;
        let est_monthly_savings = (guard.total_saved_usd / active_days) * 30.0;

        AutopilotSummary {
            config: guard.config.clone(),
            total_actual_usd: round_usd(guard.total_actual_usd),
            total_baseline_usd: round_usd(guard.total_baseline_usd),
            total_saved_usd: round_usd(guard.total_saved_usd),
            savings_pct: (savings_pct * 10.0).round() / 10.0,
            budget_used_pct: (budget_used_pct * 10.0).round() / 10.0,
            budget_state,
            monthly_budget_remaining_usd: round_usd(remaining),
            total_turns: guard.total_turns,
            local_turns: guard.local_turns,
            economy_turns: guard.economy_turns,
            frontier_turns: guard.frontier_turns,
            cache_hit_turns: guard.cache_hit_turns,
            privacy_pinned_turns: guard.privacy_pinned_turns,
            budget_downgraded_turns: guard.budget_downgraded_turns,
            dlp_protected_turns: guard.dlp_protected_turns,
            cache_hit_rate_pct: (cache_hit_rate_pct * 10.0).round() / 10.0,
            estimated_monthly_run_rate_usd: round_usd(est_monthly_run_rate),
            estimated_monthly_savings_usd: round_usd(est_monthly_savings),
            total_input_tokens: guard.total_input_tokens,
            total_output_tokens: guard.total_output_tokens,
            cache_stats: AutopilotCacheView {
                entries: cache_stats.entries,
                hits: cache_stats.hits,
                semantic_hits: cache_stats.semantic_hits,
                misses: cache_stats.misses,
            },
            daily: guard.daily.clone(),
            recent_events: guard.recent_events.clone(),
        }
    }

    pub fn record_turn(&self, req: RecordTurnRequest) -> AutopilotEvent {
        let now_ms = current_unix_ms();
        let date = format_utc_date(now_ms / 1000);

        let mut guard = self.ledger.write();
        let baseline_model = guard.config.baseline_model.clone();
        let cache_hit = req.cache_hit.unwrap_or(false);
        let privacy_routed = req.privacy_routed.unwrap_or(false);
        let provider = req
            .provider
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| infer_provider_from_model(&req.model));

        let inferred_tier = if cache_hit {
            RouteTier::SemanticCache
        } else {
            classify_model_tier(&req.model, &provider)
        };
        let tier_str = req
            .tier
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| inferred_tier.as_str())
            .to_string();

        let actual_cost_usd = if cache_hit || tier_str == "local-free" || tier_str == "semantic-cache" {
            0.0
        } else {
            estimate_turn_cost_usd(&req.model, req.input_tokens, req.output_tokens)
        };
        let baseline_cost_usd = estimate_turn_cost_usd(&baseline_model, req.input_tokens, req.output_tokens)
            .max(actual_cost_usd);
        let saved_usd = (baseline_cost_usd - actual_cost_usd).max(0.0);

        let reason = req
            .reason
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| default_event_reason(&tier_str, privacy_routed, cache_hit));

        let event = AutopilotEvent {
            id: Uuid::new_v4().to_string(),
            timestamp_ms: now_ms,
            date: date.clone(),
            model: req.model.trim().to_string(),
            provider,
            tier: tier_str.clone(),
            input_tokens: req.input_tokens,
            output_tokens: req.output_tokens,
            actual_cost_usd: round_usd(actual_cost_usd),
            baseline_cost_usd: round_usd(baseline_cost_usd),
            saved_usd: round_usd(saved_usd),
            cache_hit,
            privacy_routed,
            reason,
        };

        guard.total_actual_usd += actual_cost_usd;
        guard.total_baseline_usd += baseline_cost_usd;
        guard.total_saved_usd += saved_usd;
        guard.total_turns += 1;
        guard.total_input_tokens += req.input_tokens;
        guard.total_output_tokens += req.output_tokens;
        if cache_hit {
            guard.cache_hit_turns += 1;
        }
        if privacy_routed {
            guard.privacy_pinned_turns += 1;
        }
        match tier_str.as_str() {
            "local-free" => guard.local_turns += 1,
            "economy-cloud" => guard.economy_turns += 1,
            "frontier-cloud" => guard.frontier_turns += 1,
            _ => {}
        }

        if let Some(bucket) = guard.daily.iter_mut().find(|d| d.date == date) {
            bucket.actual_cost_usd = round_usd(bucket.actual_cost_usd + actual_cost_usd);
            bucket.baseline_cost_usd = round_usd(bucket.baseline_cost_usd + baseline_cost_usd);
            bucket.saved_usd = round_usd(bucket.saved_usd + saved_usd);
            bucket.turns += 1;
        } else {
            guard.daily.push(DailySavingsBucket {
                date,
                actual_cost_usd: round_usd(actual_cost_usd),
                baseline_cost_usd: round_usd(baseline_cost_usd),
                saved_usd: round_usd(saved_usd),
                turns: 1,
            });
            if guard.daily.len() > MAX_DAILY_BUCKETS {
                let overflow = guard.daily.len() - MAX_DAILY_BUCKETS;
                guard.daily.drain(0..overflow);
            }
        }

        guard.recent_events.insert(0, event.clone());
        if guard.recent_events.len() > MAX_RECENT_EVENTS {
            guard.recent_events.truncate(MAX_RECENT_EVENTS);
        }

        let _ = persist_ledger(&self.path, &guard);
        event
    }

    pub fn reset_ledger(&self, cache_stats: CacheStats) -> AutopilotSummary {
        {
            let mut guard = self.ledger.write();
            let preserved_config = guard.config.clone();
            *guard = AutopilotLedger {
                config: preserved_config,
                ..AutopilotLedger::default()
            };
            let _ = persist_ledger(&self.path, &guard);
        }
        self.summary(cache_stats)
    }

    pub fn decide_route(
        &self,
        req: &AutopilotDecideRequest,
        local_models: &[DiscoveredModel],
        cache_hit: bool,
        dlp_action: Option<&str>,
    ) -> AutopilotRouteDecision {
        let cfg = self.config();
        let (budget_state, _used, _budget) = self.budget_state();
        let privacy_signals = detect_sensitive_signals(&req.prompt);
        let has_tools = req.has_tools.unwrap_or(false);
        let has_images = req.has_images.unwrap_or(false);
        let complexity = classify_prompt_complexity(&req.prompt, has_tools, has_images);

        let est_in = ((req.prompt.chars().count() as f64) / 3.2).ceil().max(120.0) as u64;
        let est_out: u64 = match complexity {
            "simple" => 180,
            "medium" => 520,
            _ => 1_100,
        };
        let requested_model = req
            .requested_model
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&cfg.baseline_model);
        let requested_provider = req
            .requested_provider
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| infer_provider_from_model(requested_model));
        let baseline_cost = estimate_turn_cost_usd(requested_model, est_in, est_out);

        let preferred_local = pick_preferred_local_model(local_models);
        let local_available = preferred_local.is_some();

        if !cfg.enabled {
            let actual = estimate_turn_cost_usd(requested_model, est_in, est_out);
            let tier = classify_model_tier(requested_model, &requested_provider);
            return AutopilotRouteDecision {
                recommended_model: requested_model.to_string(),
                recommended_provider: requested_provider,
                tier,
                reason: "Cost Autopilot is paused; honoring requested model directly.".to_string(),
                privacy_triggered: false,
                privacy_signals,
                complexity: complexity.to_string(),
                estimated_actual_cost_usd: round_usd(actual),
                estimated_baseline_cost_usd: round_usd(baseline_cost),
                estimated_saved_usd: round_usd((baseline_cost - actual).max(0.0)),
                would_override: false,
                local_available,
                budget_state,
                budget_enforced: false,
                dlp_action: dlp_action.map(str::to_string),
            };
        }

        let privacy_triggered =
            (cfg.privacy_pin_local || cfg.mode == AutopilotMode::PrivacyFirst) && !privacy_signals.is_empty();

        if cfg.semantic_cache_enabled && cache_hit && !privacy_triggered {
            return AutopilotRouteDecision {
                recommended_model: "semantic-cache".to_string(),
                recommended_provider: "rust-cache".to_string(),
                tier: RouteTier::SemanticCache,
                reason: "Matched Rust semantic cache; zero upstream token spend.".to_string(),
                privacy_triggered: false,
                privacy_signals,
                complexity: complexity.to_string(),
                estimated_actual_cost_usd: 0.0,
                estimated_baseline_cost_usd: round_usd(baseline_cost),
                estimated_saved_usd: round_usd(baseline_cost),
                would_override: true,
                local_available,
                budget_state,
                budget_enforced: false,
                dlp_action: None,
            };
        }

        let mut budget_enforced = false;
        let (rec_model, rec_provider, tier, reason) = if privacy_triggered {
            if let Some((local_id, local_runtime)) = preferred_local.clone() {
                (
                    local_id,
                    local_runtime,
                    RouteTier::LocalFree,
                    format!(
                        "Privacy lock engaged ({}): pinned sensitive prompt strictly to local runtime.",
                        privacy_signals.join(", ")
                    ),
                )
            } else {
                (
                    "gemma4:latest".to_string(),
                    "ollama".to_string(),
                    RouteTier::LocalFree,
                    format!(
                        "Privacy lock triggered ({}): start local Ollama/LM Studio runtime before dispatching.",
                        privacy_signals.join(", ")
                    ),
                )
            }
        } else if budget_state == "exceeded" && cfg.budget_hard_action == BudgetHardAction::BlockCloud {
            budget_enforced = true;
            if let Some((local_id, local_runtime)) = preferred_local.clone() {
                (
                    local_id,
                    local_runtime,
                    RouteTier::LocalFree,
                    "Monthly budget reached 100%; cloud dispatch blocked, falling back to local runtime."
                        .to_string(),
                )
            } else {
                (
                    "budget-blocked".to_string(),
                    "finops-guard".to_string(),
                    RouteTier::LocalFree,
                    "Monthly budget reached 100%; cloud dispatch is blocked by FinOps circuit breaker."
                        .to_string(),
                )
            }
        } else if budget_state == "exceeded" && cfg.budget_hard_action == BudgetHardAction::Downgrade {
            budget_enforced = true;
            if let Some((local_id, local_runtime)) = preferred_local.clone() {
                (
                    local_id,
                    local_runtime,
                    RouteTier::LocalFree,
                    "Monthly budget reached 100%; auto-downgraded request to local runtime ($0)."
                        .to_string(),
                )
            } else {
                (
                    ECONOMY_DEFAULT_MODEL.to_string(),
                    ECONOMY_DEFAULT_PROVIDER.to_string(),
                    RouteTier::EconomyCloud,
                    "Monthly budget reached 100%; auto-downgraded request to economy cloud tier."
                        .to_string(),
                )
            }
        } else {
            match cfg.mode {
                AutopilotMode::MaxQuality => (
                    requested_model.to_string(),
                    requested_provider.clone(),
                    classify_model_tier(requested_model, &requested_provider),
                    "Max Quality mode keeps your selected frontier model without cost downgrade.".to_string(),
                ),
                AutopilotMode::PrivacyFirst => {
                    if let Some((local_id, local_runtime)) = preferred_local.clone() {
                        (
                            local_id,
                            local_runtime,
                            RouteTier::LocalFree,
                            "Privacy-First mode routes workloads through your local model runtime at $0 cost."
                                .to_string(),
                        )
                    } else {
                        (
                            ECONOMY_DEFAULT_MODEL.to_string(),
                            ECONOMY_DEFAULT_PROVIDER.to_string(),
                            RouteTier::EconomyCloud,
                            "No local runtime online; falling back to lowest-cost economy cloud tier."
                                .to_string(),
                        )
                    }
                }
                AutopilotMode::MaxSavings => {
                    if let Some((local_id, local_runtime)) = preferred_local.clone() {
                        if !has_tools && !has_images && complexity != "complex" {
                            (
                                local_id,
                                local_runtime,
                                RouteTier::LocalFree,
                                "Max Savings offloaded prompt to discovered local runtime ($0 upstream cost)."
                                    .to_string(),
                            )
                        } else {
                            (
                                ECONOMY_DEFAULT_MODEL.to_string(),
                                ECONOMY_DEFAULT_PROVIDER.to_string(),
                                RouteTier::EconomyCloud,
                                "Max Savings routed multi-step/tool prompt to high-value economy cloud tier."
                                    .to_string(),
                            )
                        }
                    } else {
                        (
                            ECONOMY_DEFAULT_MODEL.to_string(),
                            ECONOMY_DEFAULT_PROVIDER.to_string(),
                            RouteTier::EconomyCloud,
                            "Max Savings selected economy cloud tier (10x cheaper than frontier baseline)."
                                .to_string(),
                        )
                    }
                }
                AutopilotMode::Balanced => {
                    if cfg.prefer_local_for_simple
                        && complexity == "simple"
                        && !has_tools
                        && !has_images
                    {
                        if let Some((local_id, local_runtime)) = preferred_local.clone() {
                            (
                                local_id,
                                local_runtime,
                                RouteTier::LocalFree,
                                "Balanced Autopilot matched a simple prompt to your local runtime at $0 cost."
                                    .to_string(),
                            )
                        } else {
                            (
                                ECONOMY_DEFAULT_MODEL.to_string(),
                                ECONOMY_DEFAULT_PROVIDER.to_string(),
                                RouteTier::EconomyCloud,
                                "Balanced Autopilot routed simple prompt to economy cloud tier (no local runtime online)."
                                    .to_string(),
                            )
                        }
                    } else if complexity == "complex" || has_tools || has_images {
                        let frontier = if requested_model.eq_ignore_ascii_case(ECONOMY_DEFAULT_MODEL) {
                            DEFAULT_BASELINE_MODEL
                        } else {
                            requested_model
                        };
                        let fp = infer_provider_from_model(frontier);
                        (
                            frontier.to_string(),
                            fp.clone(),
                            classify_model_tier(frontier, &fp),
                            "Balanced Autopilot preserved high-reasoning frontier tier for complex/tool workload."
                                .to_string(),
                        )
                    } else {
                        (
                            ECONOMY_DEFAULT_MODEL.to_string(),
                            ECONOMY_DEFAULT_PROVIDER.to_string(),
                            RouteTier::EconomyCloud,
                            "Balanced Autopilot selected economy cloud tier for standard reasoning with ~85% savings."
                                .to_string(),
                        )
                    }
                }
            }
        };

        let est_actual = if tier == RouteTier::LocalFree || tier == RouteTier::SemanticCache {
            0.0
        } else {
            estimate_turn_cost_usd(&rec_model, est_in, est_out)
        };
        let would_override = !rec_model.eq_ignore_ascii_case(requested_model);

        AutopilotRouteDecision {
            recommended_model: rec_model,
            recommended_provider: rec_provider,
            tier,
            reason,
            privacy_triggered,
            privacy_signals,
            complexity: complexity.to_string(),
            estimated_actual_cost_usd: round_usd(est_actual),
            estimated_baseline_cost_usd: round_usd(baseline_cost),
            estimated_saved_usd: round_usd((baseline_cost - est_actual).max(0.0)),
            would_override,
            local_available,
            budget_state,
            budget_enforced,
            dlp_action: if privacy_triggered {
                dlp_action.map(str::to_string)
            } else {
                None
            },
        }
    }
}

fn compute_budget_state(used_usd: f64, budget_usd: f64, warning_pct: f64) -> &'static str {
    if budget_usd <= 0.0 {
        return "healthy";
    }
    let ratio_pct = (used_usd / budget_usd) * 100.0;
    if ratio_pct >= 100.0 {
        "exceeded"
    } else if ratio_pct >= warning_pct {
        "warning"
    } else {
        "healthy"
    }
}

pub fn default_autopilot_path() -> PathBuf {
    let base = std::env::var("MATEONE_DATA_DIR")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            let home = std::env::var("HOME")
                .or_else(|_| std::env::var("USERPROFILE"))
                .unwrap_or_else(|_| ".".to_string());
            PathBuf::from(home).join(".mateone")
        });
    base.join("cost-autopilot.json")
}

fn load_ledger(path: &PathBuf) -> Option<AutopilotLedger> {
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

fn persist_ledger(path: &PathBuf, ledger: &AutopilotLedger) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("json.tmp");
    let body = serde_json::to_string_pretty(ledger).unwrap_or_else(|_| "{}".to_string());
    fs::write(&tmp, body)?;
    fs::rename(&tmp, path)?;
    Ok(())
}

pub fn detect_sensitive_signals(prompt: &str) -> Vec<String> {
    let mut signals = Vec::new();
    let lower = prompt.to_lowercase();

    let key_prefixes = [
        ("sk-", "api_key"),
        ("ghp_", "github_token"),
        ("xoxb-", "slack_token"),
        ("aiza", "google_api_key"),
        ("akia", "aws_access_key"),
        ("begin private key", "private_key"),
    ];
    for (needle, label) in key_prefixes {
        if lower.contains(needle) && !signals.iter().any(|s| s == label) {
            signals.push(label.to_string());
        }
    }

    let secret_cues = [
        "password=",
        "secret=",
        "api_key=",
        "access_token=",
        "jwt_secret",
        "身份证",
        "银行卡",
        "内网ip",
        "数据库密码",
        "生产密钥",
    ];
    for cue in secret_cues {
        if lower.contains(cue) {
            signals.push("credential_or_pii".to_string());
            break;
        }
    }

    if contains_private_ipv4(prompt) {
        signals.push("private_ipv4".to_string());
    }

    signals
}

fn contains_private_ipv4(text: &str) -> bool {
    for token in text.split(|c: char| !c.is_ascii_digit() && c != '.') {
        let parts: Vec<&str> = token.split('.').collect();
        if parts.len() != 4 {
            continue;
        }
        if let (Ok(a), Ok(b), Ok(_), Ok(_)) = (
            parts[0].parse::<u8>(),
            parts[1].parse::<u8>(),
            parts[2].parse::<u8>(),
            parts[3].parse::<u8>(),
        ) {
            if a == 10 || (a == 192 && b == 168) || (a == 172 && (16..=31).contains(&b)) {
                return true;
            }
        }
    }
    false
}

pub fn classify_prompt_complexity(prompt: &str, has_tools: bool, has_images: bool) -> &'static str {
    let char_len = prompt.chars().count();
    let lower = prompt.to_lowercase();
    let complex_cues = [
        "architecture",
        "refactor",
        "distributed",
        "concurrency",
        "benchmark",
        "multi-file",
        "security audit",
        "架构",
        "重构",
        "并发",
        "性能优化",
        "全栈",
    ];
    let has_complex_cue = complex_cues.iter().any(|cue| lower.contains(cue));
    let has_code_block = prompt.contains("```") || prompt.lines().count() >= 10;

    if has_images || has_tools || char_len >= 900 || has_complex_cue {
        "complex"
    } else if char_len >= 220 || has_code_block {
        "medium"
    } else {
        "simple"
    }
}

pub fn estimate_model_rates_per_1k(model: &str) -> (f64, f64) {
    let lower = model.trim().to_lowercase();
    if is_local_model_name(&lower) {
        return (0.0, 0.0);
    }
    if let Some(rates) = crate::catalog::lookup_model_rates_per_1k(&lower) {
        return rates;
    }
    if lower.contains("gpt-6") && lower.contains("astra") {
        return (0.010, 0.050);
    }
    if lower.contains("claude-opus-5") {
        return (0.004, 0.020);
    }
    if lower.contains("claude-sonnet-5") {
        return (0.002, 0.010);
    }
    if lower.contains("opus") {
        return (0.005, 0.025);
    }
    if lower.contains("deepseek-reasoner") || lower.contains("deepseek-r1") {
        return (0.00055, 0.00219);
    }
    if lower.contains("deepseek")
        || lower.contains("gpt-4o-mini")
        || lower.contains("gpt-5-mini")
        || lower.contains("flash")
        || lower.contains("haiku")
        || lower.contains("luna")
        || lower.contains("mini")
        || lower.contains("qwen-turbo")
        || lower.contains("qwen-plus")
        || lower.contains("kimi")
    {
        return (0.00014, 0.00028);
    }
    if lower.contains("gpt-6") || lower.contains("gpt-5") || lower.contains("o3") {
        return (0.002, 0.010);
    }
    (0.002, 0.010)
}

pub fn estimate_turn_cost_usd(model: &str, input_tokens: u64, output_tokens: u64) -> f64 {
    let (in_rate, out_rate) = estimate_model_rates_per_1k(model);
    ((input_tokens as f64) / 1000.0) * in_rate + ((output_tokens as f64) / 1000.0) * out_rate
}

pub fn classify_model_tier(model: &str, provider: &str) -> RouteTier {
    let m = model.trim().to_lowercase();
    let p = provider.trim().to_lowercase();
    if p.contains("ollama")
        || p.contains("lmstudio")
        || p.contains("llamacpp")
        || p.contains("magpie")
        || p == "local"
        || is_local_model_name(&m)
    {
        return RouteTier::LocalFree;
    }
    if m.contains("deepseek")
        || m.contains("mini")
        || m.contains("flash")
        || m.contains("haiku")
        || m.contains("qwen-turbo")
        || m.contains("qwen-plus")
    {
        return RouteTier::EconomyCloud;
    }
    RouteTier::FrontierCloud
}

fn is_local_model_name(lower: &str) -> bool {
    lower.contains(":latest")
        || lower.contains(":7b")
        || lower.contains(":8b")
        || lower.contains(":14b")
        || lower.contains(":32b")
        || lower.starts_with("gemma")
        || lower.starts_with("llama")
        || lower.starts_with("phi")
        || lower.starts_with("mistral")
        || lower.starts_with("ollama/")
        || lower.starts_with("local/")
        || lower.contains("magpie")
}

fn infer_provider_from_model(model: &str) -> String {
    let lower = model.trim().to_lowercase();
    if is_local_model_name(&lower) {
        return "ollama".to_string();
    }
    if lower.contains("claude") {
        return "anthropic".to_string();
    }
    if lower.contains("deepseek") {
        return "deepseek".to_string();
    }
    if lower.contains("gemini") {
        return "gemini".to_string();
    }
    if lower.contains("kimi") || lower.contains("moonshot") {
        return "kimi".to_string();
    }
    if lower.contains("gpt") || lower.starts_with('o') {
        return "openai".to_string();
    }
    "cloud".to_string()
}

fn pick_preferred_local_model(models: &[DiscoveredModel]) -> Option<(String, String)> {
    if models.is_empty() {
        return None;
    }
    let priority = ["qwen", "gemma", "deepseek", "llama"];
    for prefix in priority {
        if let Some(m) = models.iter().find(|m| m.id.to_lowercase().contains(prefix)) {
            return Some((m.id.clone(), runtime_name(m.runtime).to_string()));
        }
    }
    let first = &models[0];
    Some((first.id.clone(), runtime_name(first.runtime).to_string()))
}

fn runtime_name(kind: crate::discovery::LocalRuntimeKind) -> &'static str {
    match kind {
        crate::discovery::LocalRuntimeKind::Ollama => "ollama",
        crate::discovery::LocalRuntimeKind::LmStudio => "lmstudio",
        crate::discovery::LocalRuntimeKind::LlamaCpp => "llamacpp",
        crate::discovery::LocalRuntimeKind::Magpie => "magpie",
        crate::discovery::LocalRuntimeKind::Remote => "remote-local",
    }
}

fn default_event_reason(tier: &str, privacy_routed: bool, cache_hit: bool) -> String {
    if cache_hit || tier == "semantic-cache" {
        return "Served from Rust semantic cache ($0)".to_string();
    }
    if privacy_routed {
        return "Privacy lock pinned sensitive turn to local runtime".to_string();
    }
    match tier {
        "local-free" => "Executed on local runtime ($0 cloud spend)".to_string(),
        "economy-cloud" => "Routed via economy cloud tier (~85% cheaper than frontier)".to_string(),
        _ => "Dispatched on frontier model tier".to_string(),
    }
}

fn round_usd(v: f64) -> f64 {
    if !v.is_finite() {
        return 0.0;
    }
    (v * 1_000_000.0).round() / 1_000_000.0
}

fn current_unix_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn format_utc_date(secs: i64) -> String {
    let z = secs.div_euclid(86_400) + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    format!("{:04}-{:02}-{:02}", year, m, d)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::discovery::LocalRuntimeKind;

    fn temp_store(name: &str) -> CostAutopilotStore {
        let dir = std::env::temp_dir().join(format!("mateone-autopilot-{}-{}", name, Uuid::new_v4()));
        CostAutopilotStore::new(dir.join("cost-autopilot.json"))
    }

    fn fake_local_models() -> Vec<DiscoveredModel> {
        vec![DiscoveredModel {
            id: "gemma4:latest".to_string(),
            display_name: "gemma4:latest".to_string(),
            runtime: LocalRuntimeKind::Ollama,
            base_url: "http://127.0.0.1:11434".to_string(),
            parameter_size: Some("4B".to_string()),
            context_window: Some(32768),
            ..DiscoveredModel::default()
        }]
    }

    #[test]
    fn test_privacy_lock_pins_secret_prompts_to_local_model() {
        let store = temp_store("privacy");
        let decision = store.decide_route(
            &AutopilotDecideRequest {
                prompt: "Debug this OpenAI key sk-live-1234567890 on server 192.168.10.22".to_string(),
                requested_model: Some("claude-opus-5-5".to_string()),
                requested_provider: Some("anthropic".to_string()),
                has_tools: Some(false),
                has_images: Some(false),
            },
            &fake_local_models(),
            false,
            Some("redact"),
        );

        assert!(decision.privacy_triggered);
        assert!(decision.privacy_signals.iter().any(|s| s == "api_key"));
        assert!(decision.privacy_signals.iter().any(|s| s == "private_ipv4"));
        assert_eq!(decision.tier, RouteTier::LocalFree);
        assert_eq!(decision.recommended_model, "gemma4:latest");
        assert_eq!(decision.estimated_actual_cost_usd, 0.0);
        assert_eq!(decision.dlp_action.as_deref(), Some("redact"));
        assert!(decision.estimated_saved_usd > 0.0);
    }

    #[test]
    fn test_balanced_routes_simple_local_and_complex_frontier() {
        let store = temp_store("balanced");
        let simple = store.decide_route(
            &AutopilotDecideRequest {
                prompt: "Say hello in three words".to_string(),
                requested_model: Some("claude-sonnet-5-5".to_string()),
                requested_provider: None,
                has_tools: Some(false),
                has_images: Some(false),
            },
            &fake_local_models(),
            false,
            None,
        );
        assert_eq!(simple.complexity, "simple");
        assert_eq!(simple.tier, RouteTier::LocalFree);

        let complex_sonnet = store.decide_route(
            &AutopilotDecideRequest {
                prompt: "Design a distributed architecture and refactor our Rust workspace".to_string(),
                requested_model: Some("claude-sonnet-5-5".to_string()),
                requested_provider: None,
                has_tools: Some(true),
                has_images: Some(false),
            },
            &fake_local_models(),
            false,
            None,
        );
        assert_eq!(complex_sonnet.complexity, "complex");
        assert_eq!(complex_sonnet.tier, RouteTier::FrontierCloud);
        assert_eq!(complex_sonnet.recommended_model, "claude-sonnet-5-5");

        let complex_opus = store.decide_route(
            &AutopilotDecideRequest {
                prompt: "Design a distributed architecture and refactor our Rust workspace".to_string(),
                requested_model: Some("claude-opus-5-5".to_string()),
                requested_provider: None,
                has_tools: Some(true),
                has_images: Some(false),
            },
            &fake_local_models(),
            false,
            None,
        );
        let complex_astra = store.decide_route(
            &AutopilotDecideRequest {
                prompt: "Design a distributed architecture and refactor our Rust workspace".to_string(),
                requested_model: Some("gpt-6.3-astra".to_string()),
                requested_provider: None,
                has_tools: Some(true),
                has_images: Some(false),
            },
            &fake_local_models(),
            false,
            None,
        );
        assert_eq!(complex_astra.recommended_model, "gpt-6.3-astra");
        assert!(complex_opus.estimated_baseline_cost_usd > complex_sonnet.estimated_baseline_cost_usd);
        assert!(complex_astra.estimated_baseline_cost_usd > complex_opus.estimated_baseline_cost_usd);
    }

    #[test]
    fn test_budget_warning_downgrade_and_block_cloud() {
        let store = temp_store("budget-circuit");
        store.update_config(CostAutopilotConfig {
            monthly_budget_usd: 1.0,
            budget_warning_pct: 80.0,
            budget_hard_action: BudgetHardAction::Downgrade,
            ..CostAutopilotConfig::default()
        });

        // Spend ~$0.85 -> warning
        store.record_turn(RecordTurnRequest {
            model: "claude-opus-5-5".to_string(),
            provider: Some("anthropic".to_string()),
            input_tokens: 100_000,
            output_tokens: 22_500,
            cache_hit: Some(false),
            privacy_routed: Some(false),
            tier: Some("frontier-cloud".to_string()),
            reason: None,
        });
        let (state, used, _) = store.budget_state();
        assert_eq!(state, "warning");
        assert!((0.80..1.0).contains(&used));

        // Push past $1.00 -> exceeded
        store.record_turn(RecordTurnRequest {
            model: "claude-opus-5-5".to_string(),
            provider: Some("anthropic".to_string()),
            input_tokens: 50_000,
            output_tokens: 10_000,
            cache_hit: Some(false),
            privacy_routed: Some(false),
            tier: Some("frontier-cloud".to_string()),
            reason: None,
        });
        let downgraded = store.decide_route(
            &AutopilotDecideRequest {
                prompt: "Design a distributed architecture and refactor our Rust workspace".to_string(),
                requested_model: Some("claude-opus-5-5".to_string()),
                requested_provider: None,
                has_tools: Some(true),
                has_images: Some(false),
            },
            &[],
            false,
            None,
        );
        assert_eq!(downgraded.budget_state, "exceeded");
        assert!(downgraded.budget_enforced);
        assert_eq!(downgraded.tier, RouteTier::EconomyCloud);

        // Switch hard action to BlockCloud
        let mut cfg = store.config();
        cfg.budget_hard_action = BudgetHardAction::BlockCloud;
        store.update_config(cfg);
        let blocked = store.decide_route(
            &AutopilotDecideRequest {
                prompt: "Refactor the entire backend service".to_string(),
                requested_model: Some("claude-opus-5-5".to_string()),
                requested_provider: None,
                has_tools: Some(true),
                has_images: Some(false),
            },
            &[],
            false,
            None,
        );
        assert!(blocked.budget_enforced);
        assert_eq!(blocked.recommended_model, "budget-blocked");

        let summary = store.summary(CacheStats {
            entries: 3,
            capacity: 512,
            hits: 3,
            semantic_hits: 1,
            misses: 6,
            evictions: 0,
        });
        assert_eq!(summary.cache_hit_rate_pct, 40.0);
        assert_eq!(summary.budget_state, "exceeded");
    }

    #[test]
    fn test_record_and_persist_savings_ledger() {
        let dir = std::env::temp_dir().join(format!("mateone-autopilot-persist-{}", Uuid::new_v4()));
        let path = dir.join("cost-autopilot.json");
        let store = CostAutopilotStore::new(path.clone());

        store.update_config(CostAutopilotConfig {
            mode: AutopilotMode::MaxSavings,
            monthly_budget_usd: 50.0,
            ..CostAutopilotConfig::default()
        });

        let ev = store.record_turn(RecordTurnRequest {
            model: "gemma4:latest".to_string(),
            provider: Some("ollama".to_string()),
            input_tokens: 1_000,
            output_tokens: 500,
            cache_hit: Some(false),
            privacy_routed: Some(true),
            tier: None,
            reason: None,
        });
        assert_eq!(ev.actual_cost_usd, 0.0);
        assert!(ev.saved_usd > 0.005);

        let reloaded = CostAutopilotStore::new(path);
        let summary = reloaded.summary(CacheStats {
            entries: 2,
            capacity: 512,
            hits: 1,
            semantic_hits: 1,
            misses: 0,
            evictions: 0,
        });
        assert_eq!(summary.config.mode, AutopilotMode::MaxSavings);
        assert_eq!(summary.total_turns, 1);
        assert_eq!(summary.local_turns, 1);
        assert_eq!(summary.privacy_pinned_turns, 1);
        assert_eq!(summary.savings_pct, 100.0);
        assert_eq!(summary.daily.len(), 1);
        assert_eq!(summary.recent_events.len(), 1);
    }
}
