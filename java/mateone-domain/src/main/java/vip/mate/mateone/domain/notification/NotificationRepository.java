package vip.mate.mateone.domain.notification;

import java.util.List;
import java.util.Optional;

public interface NotificationRepository {
    DevicePushToken savePushToken(DevicePushToken token);

    Optional<DevicePushToken> findPushToken(String accountId, String deviceId, String provider);

    List<DevicePushToken> findEnabledPushTokensByAccount(String accountId);

    void deletePushToken(String accountId, String deviceId, String provider);

    CloudNotification saveNotification(CloudNotification notification);

    Optional<CloudNotification> findNotificationById(String id);

    List<CloudNotification> findNotificationsByAccount(String accountId, boolean unreadOnly, int limit);

    int markAllRead(String accountId, long readAt);
}
