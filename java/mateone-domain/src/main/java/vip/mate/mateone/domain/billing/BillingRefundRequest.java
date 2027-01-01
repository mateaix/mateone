package vip.mate.mateone.domain.billing;

public record BillingRefundRequest(
        String id,
        String orderId,
        String accountId,
        long amountUsdMicros,
        String reason,
        String status,
        String reviewedBy,
        String reviewNote,
        long createdAt,
        long updatedAt
) {
}
