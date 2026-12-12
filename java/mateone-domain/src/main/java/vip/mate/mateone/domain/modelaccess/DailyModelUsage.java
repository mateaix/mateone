package vip.mate.mateone.domain.modelaccess;

public record DailyModelUsage(
        String id,
        String accountId,
        String usageDate,
        String providerId,
        String modelId,
        String harnessKind,
        long inputTokens,
        long outputTokens,
        long cacheReadTokens,
        long cacheWriteTokens,
        long costUsdMicros,
        long requestCount
) {
}
