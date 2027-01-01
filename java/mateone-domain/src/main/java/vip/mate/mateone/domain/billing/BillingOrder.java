package vip.mate.mateone.domain.billing;

public record BillingOrder(
        String id,
        String accountId,
        String orderType,
        String offerCode,
        String purchaseOptionId,
        String idempotencyKey,
        long amountUsdMicros,
        String currency,
        String status,
        String paymentProvider,
        String externalOrderId,
        String checkoutUrl,
        String metadataJson,
        Long paidAt,
        Long expiresAt,
        long createdAt,
        long updatedAt
) {
}
