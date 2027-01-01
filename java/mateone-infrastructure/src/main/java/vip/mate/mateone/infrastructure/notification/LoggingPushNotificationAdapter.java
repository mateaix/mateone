package vip.mate.mateone.infrastructure.notification;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import vip.mate.mateone.application.port.PushNotificationPort;
import vip.mate.mateone.domain.notification.CloudNotification;
import vip.mate.mateone.domain.notification.DevicePushToken;

import java.util.List;
import java.util.stream.Collectors;

@Component
public class LoggingPushNotificationAdapter implements PushNotificationPort {

    private static final Logger log = LoggerFactory.getLogger(LoggingPushNotificationAdapter.class);

    @Override
    public PushDispatchResult dispatch(List<DevicePushToken> tokens, CloudNotification notification) {
        if (tokens == null || tokens.isEmpty()) {
            return new PushDispatchResult(0, 0, "none");
        }
        String providers = tokens.stream()
                .map(DevicePushToken::provider)
                .distinct()
                .sorted()
                .collect(Collectors.joining(","));
        log.info(
                "Dispatched cloud notification id={} category={} to {} device token(s) via [{}]",
                notification.id(),
                notification.category(),
                tokens.size(),
                providers
        );
        return new PushDispatchResult(tokens.size(), tokens.size(), providers);
    }
}
