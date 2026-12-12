use std::collections::HashMap;

use parking_lot::RwLock;
use serde::{Deserialize, Serialize};

pub const DEFAULT_COOLDOWN_MS: i64 = 30_000;
const EWMA_ALPHA: f64 = 0.25;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RouteTarget {
    pub id: String,
    pub provider: String,
    pub model: String,
    pub cost_per_1k_usd: f64,
    pub base_priority: u32,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CircuitState {
    Closed,
    Open { opened_at_ms: i64 },
    HalfOpen,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TargetHealth {
    pub ewma_latency_ms: f64,
    pub success_count: u64,
    pub error_count: u64,
    pub consecutive_failures: u32,
    pub circuit: CircuitState,
}

impl Default for TargetHealth {
    fn default() -> Self {
        Self {
            ewma_latency_ms: 250.0,
            success_count: 0,
            error_count: 0,
            consecutive_failures: 0,
            circuit: CircuitState::Closed,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RoutingStrategy {
    LowestLatency,
    LowestCost,
    Balanced,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RouteTargetSnapshot {
    pub target: RouteTarget,
    pub health: TargetHealth,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RouteDecision {
    pub target: RouteTarget,
    pub health: TargetHealth,
    pub score: f64,
    pub strategy: RoutingStrategy,
}

#[derive(Debug, Clone)]
struct TargetEntry {
    target: RouteTarget,
    health: TargetHealth,
}

pub struct SmartLlmRouter {
    entries: RwLock<HashMap<String, TargetEntry>>,
    cooldown_ms: i64,
}

impl Default for SmartLlmRouter {
    fn default() -> Self {
        let router = Self::new(DEFAULT_COOLDOWN_MS);
        router.register_target(RouteTarget {
            id: "anthropic-sonnet".to_string(),
            provider: "anthropic".to_string(),
            model: "claude-sonnet-4".to_string(),
            cost_per_1k_usd: 0.009,
            base_priority: 1,
        });
        router.register_target(RouteTarget {
            id: "openai-gpt5".to_string(),
            provider: "openai".to_string(),
            model: "gpt-5".to_string(),
            cost_per_1k_usd: 0.010,
            base_priority: 2,
        });
        router.register_target(RouteTarget {
            id: "deepseek-chat".to_string(),
            provider: "deepseek".to_string(),
            model: "deepseek-chat".to_string(),
            cost_per_1k_usd: 0.001,
            base_priority: 3,
        });
        router
    }
}

impl SmartLlmRouter {
    pub fn new(cooldown_ms: i64) -> Self {
        Self {
            entries: RwLock::new(HashMap::new()),
            cooldown_ms: cooldown_ms.max(1),
        }
    }

    pub fn register_target(&self, target: RouteTarget) {
        self.entries.write().insert(
            target.id.clone(),
            TargetEntry {
                target,
                health: TargetHealth::default(),
            },
        );
    }

    pub fn list_targets(&self) -> Vec<RouteTargetSnapshot> {
        let mut list: Vec<_> = self
            .entries
            .read()
            .values()
            .map(|e| RouteTargetSnapshot {
                target: e.target.clone(),
                health: e.health.clone(),
            })
            .collect();
        list.sort_by_key(|item| item.target.base_priority);
        list
    }

    pub fn record_outcome(
        &self,
        target_id: &str,
        latency_ms: f64,
        ok: bool,
        now_ms: i64,
    ) -> Result<TargetHealth, String> {
        let mut guard = self.entries.write();
        let entry = guard
            .get_mut(target_id)
            .ok_or_else(|| format!("Unknown route target '{target_id}'"))?;

        let clamped_latency = latency_ms.max(1.0);
        let h = &mut entry.health;
        if h.success_count + h.error_count == 0 {
            h.ewma_latency_ms = clamped_latency;
        } else {
            h.ewma_latency_ms =
                EWMA_ALPHA * clamped_latency + (1.0 - EWMA_ALPHA) * h.ewma_latency_ms;
        }

        if ok {
            h.success_count += 1;
            h.consecutive_failures = 0;
            if matches!(h.circuit, CircuitState::HalfOpen | CircuitState::Open { .. }) {
                h.circuit = CircuitState::Closed;
            }
        } else {
            h.error_count += 1;
            h.consecutive_failures += 1;
            let total = h.success_count + h.error_count;
            let high_err_rate = total >= 4 && (h.error_count as f64 / total as f64) >= 0.5;
            if matches!(h.circuit, CircuitState::HalfOpen)
                || h.consecutive_failures >= 3
                || high_err_rate
            {
                h.circuit = CircuitState::Open {
                    opened_at_ms: now_ms,
                };
            }
        }
        Ok(h.clone())
    }

    pub fn select_target(&self, strategy: RoutingStrategy, now_ms: i64) -> Option<RouteDecision> {
        let mut guard = self.entries.write();
        let mut best: Option<RouteDecision> = None;

        for entry in guard.values_mut() {
            if let CircuitState::Open { opened_at_ms } = entry.health.circuit {
                if now_ms - opened_at_ms >= self.cooldown_ms {
                    entry.health.circuit = CircuitState::HalfOpen;
                } else {
                    continue;
                }
            }

            let score = match strategy {
                RoutingStrategy::LowestLatency => entry.health.ewma_latency_ms,
                RoutingStrategy::LowestCost => entry.target.cost_per_1k_usd,
                RoutingStrategy::Balanced => {
                    entry.health.ewma_latency_ms * 0.001 + entry.target.cost_per_1k_usd * 100.0
                }
            };

            let replace = match &best {
                None => true,
                Some(cur) => {
                    score < cur.score
                        || ((score - cur.score).abs() < 1e-9
                            && entry.target.base_priority < cur.target.base_priority)
                }
            };
            if replace {
                best = Some(RouteDecision {
                    target: entry.target.clone(),
                    health: entry.health.clone(),
                    score,
                    strategy,
                });
            }
        }
        best
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_router() -> SmartLlmRouter {
        let r = SmartLlmRouter::new(30_000);
        r.register_target(RouteTarget {
            id: "fast-expensive".to_string(),
            provider: "anthropic".to_string(),
            model: "claude-sonnet-4".to_string(),
            cost_per_1k_usd: 0.012,
            base_priority: 1,
        });
        r.register_target(RouteTarget {
            id: "slow-cheap".to_string(),
            provider: "deepseek".to_string(),
            model: "deepseek-chat".to_string(),
            cost_per_1k_usd: 0.001,
            base_priority: 2,
        });
        r
    }

    #[test]
    fn updates_ewma_trips_circuit_and_recovers_after_cooldown() {
        let router = test_router();
        router
            .record_outcome("fast-expensive", 100.0, true, 1_000)
            .unwrap();
        let h2 = router
            .record_outcome("fast-expensive", 200.0, true, 2_000)
            .unwrap();
        assert!((h2.ewma_latency_ms - 125.0).abs() < 1e-6);

        assert_eq!(
            router
                .select_target(RoutingStrategy::LowestCost, 2_500)
                .unwrap()
                .target
                .id,
            "slow-cheap"
        );
        assert_eq!(
            router
                .select_target(RoutingStrategy::LowestLatency, 2_500)
                .unwrap()
                .target
                .id,
            "fast-expensive"
        );

        // Trip fast-expensive after 3 consecutive failures -> falls back to slow-cheap
        for i in 0..3 {
            router
                .record_outcome("fast-expensive", 500.0, false, 3_000 + i * 100)
                .unwrap();
        }
        assert_eq!(
            router
                .select_target(RoutingStrategy::LowestLatency, 4_000)
                .unwrap()
                .target
                .id,
            "slow-cheap"
        );

        // After 30s cooldown -> fast-expensive enters HalfOpen and recovers on success
        router
            .record_outcome("slow-cheap", 400.0, true, 5_000)
            .unwrap();
        let after_cooldown = router
            .select_target(RoutingStrategy::LowestLatency, 35_000)
            .unwrap();
        assert_eq!(after_cooldown.target.id, "fast-expensive");
        assert_eq!(after_cooldown.health.circuit, CircuitState::HalfOpen);

        let closed = router
            .record_outcome("fast-expensive", 90.0, true, 35_100)
            .unwrap();
        assert_eq!(closed.circuit, CircuitState::Closed);
    }
}
