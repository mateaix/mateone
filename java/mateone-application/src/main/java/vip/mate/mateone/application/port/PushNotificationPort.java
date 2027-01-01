package vip.mate.mateone.application.port;

import vip.mate.mateone.domain.notification.CloudNotification;
import vip.mate.mateone.domain.notification.DevicePushToken;

import java.util.List;

public interface PushNotificationPort {
    record PushDispatchResult(
            int attempted,
            int delivered,
            String providerSummary
    ) {
    }

    PushDispatchResult dispatch(List<DevicePushToken> tokens, CloudNotification notification);
}
