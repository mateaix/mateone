package vip.mate.mateone.domain.ops;

public record CloudToolUsageLog(
        String id,
        String accountId,
        String tenantId,
        String toolName,
        String idempotencyKey,
        int units,
        long billableCostUsdMicros,
        boolean freeTierUsed,
        String status,
        long createdAt
) {
}
