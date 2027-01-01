package vip.mate.mateone.domain.sharing;

public record CloudShareGrant(
        String id,
        String grantType,
        String ownerAccountId,
        String tenantId,
        String resourceId,
        String resourceName,
        String inviteTokenHash,
        String invitePreview,
        String granteeAccountId,
        boolean guestAllowed,
        String permissionsJson,
        long quotaLimitUsdMicros,
        long quotaUsedUsdMicros,
        int maxUses,
        int usedCount,
        String status,
        Long expiresAt,
        long createdAt,
        long updatedAt
) {
}
