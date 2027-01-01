package vip.mate.mateone.application.notification;

import vip.mate.mateone.application.port.PushNotificationPort;
import vip.mate.mateone.application.port.RealtimeEventPublisherPort;
import vip.mate.mateone.domain.notification.CloudNotification;
import vip.mate.mateone.domain.notification.DevicePushToken;
import vip.mate.mateone.domain.notification.NotificationRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

public class NotificationApplicationService {

    private static final Set<String> VALID_PLATFORMS = Set.of("ios", "android", "macos", "windows", "linux", "web");
    private static final Set<String> VALID_PROVIDERS = Set.of("apns", "fcm", "webpush", "hmspush");

    public record RegisterPushTokenCommand(
            String platform,
            String provider,
            String token,
            Long tokenEpoch,
            Boolean enabled
    ) {
    }

    public record PushTokenView(
            String id,
            String deviceId,
            String platform,
            String provider,
            String tokenMasked,
            long tokenEpoch,
            boolean enabled,
            long updatedAt
    ) {
    }

    public record PushTokenRegistrationResult(
            PushTokenView token,
            boolean staleIgnored
    ) {
    }

    public record SendNotificationCommand(
            String category,
            String title,
            String body,
            String payloadJson,
            String targetDeviceId
    ) {
    }

    private final NotificationRepository repository;
    private final PushNotificationPort pushPort;
    private final RealtimeEventPublisherPort eventPublisher;

    public NotificationApplicationService(
            NotificationRepository repository,
            PushNotificationPort pushPort,
            RealtimeEventPublisherPort eventPublisher
    ) {
        this.repository = repository;
        this.pushPort = pushPort;
        this.eventPublisher = eventPublisher;
    }

    public PushTokenRegistrationResult registerPushToken(
            String accountId,
            String deviceId,
            RegisterPushTokenCommand cmd
    ) {
        if (isBlank(deviceId)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.push.device_required", "deviceId is required");
        }
        if (cmd == null || isBlank(cmd.token())) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.push.token_required", "push token is required");
        }
        String devId = deviceId.trim();
        String platform = normalizePlatform(cmd.platform());
        String provider = normalizeProvider(cmd.provider(), platform);
        long now = Instant.now().toEpochMilli();
        long incomingEpoch = (cmd.tokenEpoch() != null && cmd.tokenEpoch() > 0L) ? cmd.tokenEpoch() : now;

        Optional<DevicePushToken> existingOpt = repository.findPushToken(accountId, devId, provider);
        if (existingOpt.isPresent()) {
            DevicePushToken existing = existingOpt.get();
            if (incomingEpoch < existing.tokenEpoch()) {
                // Reject delayed echo carrying an older token epoch so newer tokens are never clobbered
                return new PushTokenRegistrationResult(toTokenView(existing), true);
            }
            DevicePushToken updated = repository.savePushToken(new DevicePushToken(
                    existing.id(),
                    accountId,
                    devId,
                    platform,
                    provider,
                    cmd.token().trim(),
                    incomingEpoch,
                    cmd.enabled() == null || cmd.enabled(),
                    existing.createdAt(),
                    now
            ));
            return new PushTokenRegistrationResult(toTokenView(updated), false);
        }

        String id = "pt_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        DevicePushToken saved = repository.savePushToken(new DevicePushToken(
                id,
                accountId,
                devId,
                platform,
                provider,
                cmd.token().trim(),
                incomingEpoch,
                cmd.enabled() == null || cmd.enabled(),
                now,
                now
        ));
        return new PushTokenRegistrationResult(toTokenView(saved), false);
    }

    public void unregisterPushToken(String accountId, String deviceId, String provider) {
        if (isBlank(deviceId)) {
            return;
        }
        String devId = deviceId.trim();
        if (!isBlank(provider)) {
            repository.deletePushToken(accountId, devId, provider.trim().toLowerCase(Locale.ROOT));
            return;
        }
        for (String p : VALID_PROVIDERS) {
            repository.deletePushToken(accountId, devId, p);
        }
    }

    public List<PushTokenView> listPushTokens(String accountId) {
        return repository.findEnabledPushTokensByAccount(accountId).stream()
                .map(NotificationApplicationService::toTokenView)
                .toList();
    }

    public CloudNotification sendNotification(String accountId, SendNotificationCommand cmd) {
        if (cmd == null || isBlank(cmd.title()) || isBlank(cmd.body())) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.notification.invalid", "title and body are required");
        }
        long now = Instant.now().toEpochMilli();
        String id = "ntf_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        String category = isBlank(cmd.category()) ? "system" : cmd.category().trim().toLowerCase(Locale.ROOT);
        String targetDev = trimToNull(cmd.targetDeviceId());

        CloudNotification initial = new CloudNotification(
                id,
                accountId,
                category,
                cmd.title().trim(),
                cmd.body().trim(),
                trimToNull(cmd.payloadJson()),
                targetDev,
                false,
                0,
                now,
                null
        );
        repository.saveNotification(initial);

        List<DevicePushToken> tokens = repository.findEnabledPushTokensByAccount(accountId);
        if (targetDev != null) {
            tokens = tokens.stream().filter(t -> targetDev.equals(t.deviceId())).toList();
        }
        int delivered = 0;
        if (pushPort != null && !tokens.isEmpty()) {
            PushNotificationPort.PushDispatchResult res = pushPort.dispatch(tokens, initial);
            delivered = res != null ? res.delivered() : 0;
        }

        CloudNotification saved = repository.saveNotification(new CloudNotification(
                initial.id(), initial.accountId(), initial.category(), initial.title(), initial.body(),
                initial.payloadJson(), initial.targetDeviceId(), false, delivered, initial.createdAt(), null
        ));
        if (eventPublisher != null) {
            try {
                String json = "{\"id\":\"" + saved.id()
                        + "\",\"category\":\"" + saved.category()
                        + "\",\"pushedCount\":" + saved.pushedCount() + "}";
                eventPublisher.publishTenantEvent("org-default", accountId, "notification.created", json);
            } catch (Exception ignored) {
                // Non-blocking SSE emit
            }
        }
        return saved;
    }

    public List<CloudNotification> listNotifications(String accountId, boolean unreadOnly, int limit) {
        return repository.findNotificationsByAccount(accountId, unreadOnly, limit <= 0 ? 50 : limit);
    }

    public CloudNotification markRead(String accountId, String notificationId) {
        CloudNotification n = repository.findNotificationById(notificationId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, ErrorCode.NOT_FOUND.messageKey(), "Notification not found"));
        if (!accountId.equals(n.accountId())) {
            throw new DomainException(ErrorCode.FORBIDDEN, ErrorCode.FORBIDDEN.messageKey(), "Access denied");
        }
        if (n.readFlag()) {
            return n;
        }
        long now = Instant.now().toEpochMilli();
        return repository.saveNotification(new CloudNotification(
                n.id(), n.accountId(), n.category(), n.title(), n.body(), n.payloadJson(),
                n.targetDeviceId(), true, n.pushedCount(), n.createdAt(), now
        ));
    }

    public int markAllRead(String accountId) {
        return repository.markAllRead(accountId, Instant.now().toEpochMilli());
    }

    private static PushTokenView toTokenView(DevicePushToken t) {
        return new PushTokenView(
                t.id(), t.deviceId(), t.platform(), t.provider(), maskToken(t.token()),
                t.tokenEpoch(), t.enabled(), t.updatedAt()
        );
    }

    private static String maskToken(String token) {
        if (token == null || token.length() <= 8) return "****";
        return token.substring(0, 4) + "..." + token.substring(token.length() - 4);
    }

    private static String normalizePlatform(String raw) {
        String p = (raw == null ? "ios" : raw.trim().toLowerCase(Locale.ROOT));
        return VALID_PLATFORMS.contains(p) ? p : "web";
    }

    private static String normalizeProvider(String raw, String platform) {
        if (raw != null && !raw.isBlank()) {
            String p = raw.trim().toLowerCase(Locale.ROOT);
            if (VALID_PROVIDERS.contains(p)) return p;
        }
        return switch (platform) {
            case "ios", "macos" -> "apns";
            case "android" -> "fcm";
            default -> "webpush";
        };
    }

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }

    private static String trimToNull(String s) {
        return (s == null || s.isBlank()) ? null : s.trim();
    }
}
