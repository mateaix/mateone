package vip.mate.mateone.domain.modelaccess;

import java.util.Comparator;
import java.util.List;
import java.util.Optional;

/**
 * Subscription pool selector with remaining quota and cooldown filtering:
 * selects the highest-priority enabled subscription account that has remaining quota
 * and is not currently in cooldown.
 */
public final class SubscriptionPoolSelector {

    private SubscriptionPoolSelector() {
    }

    public static Optional<SubscriptionAccount> selectBest(
            List<SubscriptionAccount> candidates,
            String providerType,
            long nowEpochMs
    ) {
        return candidates.stream()
                .filter(SubscriptionAccount::enabled)
                .filter(c -> providerType == null || providerType.isBlank()
                        || providerType.equalsIgnoreCase(c.providerType()))
                .filter(c -> c.cooldownUntil() <= nowEpochMs)
                .filter(c -> c.quotaRemainingPct() > 0)
                .min(Comparator
                        .comparingInt(SubscriptionAccount::priority)
                        .thenComparing(Comparator.comparingInt(SubscriptionAccount::quotaRemainingPct).reversed())
                        .thenComparingLong(SubscriptionAccount::createdAt));
    }
}
