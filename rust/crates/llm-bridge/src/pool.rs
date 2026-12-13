use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PoolAccount {
    pub id: String,
    pub provider_type: String,
    pub label: String,
    pub quota_remaining_pct: u8,
    pub cooldown_until_ms: i64,
    pub priority: i32,
    pub enabled: bool,
    pub created_at_ms: i64,
}

/// Selects the best active account using subscription priority and remaining quota math.
pub fn select_best_account<'a>(
    accounts: &'a [PoolAccount],
    provider_type: Option<&str>,
    now_ms: i64,
) -> Option<&'a PoolAccount> {
    accounts
        .iter()
        .filter(|a| a.enabled)
        .filter(|a| match provider_type {
            Some(pt) if !pt.trim().is_empty() => a.provider_type.eq_ignore_ascii_case(pt.trim()),
            _ => true,
        })
        .filter(|a| a.cooldown_until_ms <= now_ms)
        .filter(|a| a.quota_remaining_pct > 0)
        .min_by(|a, b| {
            a.priority
                .cmp(&b.priority)
                .then_with(|| b.quota_remaining_pct.cmp(&a.quota_remaining_pct))
                .then_with(|| a.created_at_ms.cmp(&b.created_at_ms))
        })
}

pub fn next_cooldown_ms(now_ms: i64, status_code: u16, consecutive_failures: u32) -> i64 {
    let base_ms: i64 = match status_code {
        429 => 30_000,
        529 => 60_000,
        _ => 15_000,
    };
    let shift = consecutive_failures.min(4);
    now_ms + base_ms * (1_i64 << shift)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pool_skips_cooldown_and_zero_quota() {
        let now = 100_000;
        let accounts = vec![
            PoolAccount {
                id: "a1".into(),
                provider_type: "anthropic".into(),
                label: "Cooldown".into(),
                quota_remaining_pct: 90,
                cooldown_until_ms: now + 5_000,
                priority: 1,
                enabled: true,
                created_at_ms: 1,
            },
            PoolAccount {
                id: "a2".into(),
                provider_type: "anthropic".into(),
                label: "Empty".into(),
                quota_remaining_pct: 0,
                cooldown_until_ms: 0,
                priority: 2,
                enabled: true,
                created_at_ms: 2,
            },
            PoolAccount {
                id: "a3".into(),
                provider_type: "anthropic".into(),
                label: "Ready".into(),
                quota_remaining_pct: 80,
                cooldown_until_ms: 0,
                priority: 10,
                enabled: true,
                created_at_ms: 3,
            },
        ];
        let picked = select_best_account(&accounts, Some("anthropic"), now).unwrap();
        assert_eq!(picked.id, "a3");
        assert_eq!(next_cooldown_ms(1_000, 429, 1), 61_000);
    }
}
