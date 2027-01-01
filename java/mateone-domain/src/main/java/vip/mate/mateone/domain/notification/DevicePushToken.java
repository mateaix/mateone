package vip.mate.mateone.domain.notification;

public record DevicePushToken(
        String id,
        String accountId,
        String deviceId,
        String platform,
        String provider,
        String token,
        long tokenEpoch,
        boolean enabled,
        long createdAt,
        long updatedAt
) {
}
