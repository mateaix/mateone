package vip.mate.mateone.domain.im;

public record ImUserIdentityLink(
        String id,
        String accountId,
        String platform,
        String externalUserId,
        String externalDisplayName,
        String preferredDeviceId,
        boolean enabled,
        long createdAt,
        long updatedAt
) {
}
