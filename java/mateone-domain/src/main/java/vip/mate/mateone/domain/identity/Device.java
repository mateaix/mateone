package vip.mate.mateone.domain.identity;

public record Device(
        String id,
        String accountId,
        String deviceName,
        String platform,
        String appVersion,
        String deviceInfoJson,
        boolean remoteControlEnabled,
        boolean remoteDesktopEnabled,
        boolean online,
        boolean busy,
        long lastSeenAt,
        String pairingToken,
        long createdAt
) {
}
