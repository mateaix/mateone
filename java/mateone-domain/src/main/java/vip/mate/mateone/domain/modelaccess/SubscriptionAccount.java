package vip.mate.mateone.domain.modelaccess;

public record SubscriptionAccount(
        String id,
        String accountId,
        String providerType,
        String label,
        String credentialsEncrypted,
        String planTier,
        int quotaRemainingPct,
        long cooldownUntil,
        int priority,
        boolean enabled,
        long createdAt,
        long updatedAt
) {
}
