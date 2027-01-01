package vip.mate.mateone.domain.billing;

public record BillingSubscription(
        String id,
        String accountId,
        String planCode,
        String planTier,
        String status,
        String billingCycle,
        long monthlyGrantUsdMicros,
        long currentPeriodStart,
        long currentPeriodEnd,
        boolean cancelAtPeriodEnd,
        String pendingPlanCode,
        long createdAt,
        long updatedAt
) {
}
