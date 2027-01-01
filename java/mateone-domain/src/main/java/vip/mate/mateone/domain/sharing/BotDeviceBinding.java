package vip.mate.mateone.domain.sharing;

public record BotDeviceBinding(
        String botId,
        String ownerAccountId,
        String deviceId,
        long migrationEpoch,
        String previousDeviceId,
        String status,
        long createdAt,
        long updatedAt
) {
}
