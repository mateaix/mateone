package vip.mate.mateone.domain.notification;

public record CloudNotification(
        String id,
        String accountId,
        String category,
        String title,
        String body,
        String payloadJson,
        String targetDeviceId,
        boolean readFlag,
        int pushedCount,
        long createdAt,
        Long readAt
) {
}
