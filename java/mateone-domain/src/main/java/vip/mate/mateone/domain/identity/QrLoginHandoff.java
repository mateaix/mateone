package vip.mate.mateone.domain.identity;

public record QrLoginHandoff(
        String id,
        String creatorAccountId,
        String approvedAccountId,
        String scanTokenHash,
        String pollSecretHash,
        String status,
        String claimerDeviceId,
        String claimerDeviceName,
        String claimerPlatform,
        long expiresAt,
        long createdAt,
        long updatedAt
) {
}
