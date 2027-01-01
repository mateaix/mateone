package vip.mate.mateone.domain.billing;

public record BillingGiftCard(
        String id,
        String codeHash,
        String codePreview,
        String faceCode,
        long amountUsdMicros,
        String purchaserAccountId,
        String redeemedByAccountId,
        String senderName,
        String message,
        String status,
        Long redeemedAt,
        Long expiresAt,
        long createdAt
) {
}
