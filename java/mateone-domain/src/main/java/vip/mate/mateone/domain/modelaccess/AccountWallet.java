package vip.mate.mateone.domain.modelaccess;

public record AccountWallet(
        String accountId,
        String planTier,
        long balanceUsdMicros,
        long monthlyGrantUsdMicros,
        long totalSpentUsdMicros,
        long totalRechargedUsdMicros,
        long updatedAt
) {
}
