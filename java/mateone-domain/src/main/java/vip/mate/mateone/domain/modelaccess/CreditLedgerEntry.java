package vip.mate.mateone.domain.modelaccess;

public record CreditLedgerEntry(
        String id,
        String accountId,
        String entryType,
        long amountUsdMicros,
        long balanceAfterMicros,
        String providerId,
        String modelId,
        long inputTokens,
        long outputTokens,
        String description,
        long createdAt
) {
}
