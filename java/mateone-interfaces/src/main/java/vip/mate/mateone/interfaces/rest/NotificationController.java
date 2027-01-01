package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.notification.NotificationApplicationService;
import vip.mate.mateone.domain.notification.CloudNotification;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;
import java.util.Map;

@RestController
public class NotificationController {

    private final NotificationApplicationService notificationService;

    public NotificationController(NotificationApplicationService notificationService) {
        this.notificationService = notificationService;
    }

    @PutMapping("/api/v1/devices/{deviceId}/push-token")
    public ApiResponse<NotificationApplicationService.PushTokenRegistrationResult> registerPushToken(
            @PathVariable("deviceId") String deviceId,
            @RequestBody NotificationApplicationService.RegisterPushTokenCommand cmd
    ) {
        return ApiResponse.ok(notificationService.registerPushToken(AuthContext.requireAccountId(), deviceId, cmd));
    }

    @DeleteMapping("/api/v1/devices/{deviceId}/push-token")
    public ApiResponse<Void> unregisterPushToken(
            @PathVariable("deviceId") String deviceId,
            @RequestParam(value = "provider", required = false) String provider
    ) {
        notificationService.unregisterPushToken(AuthContext.requireAccountId(), deviceId, provider);
        return ApiResponse.ok(null);
    }

    @GetMapping("/api/v1/devices/push-tokens")
    public ApiResponse<List<NotificationApplicationService.PushTokenView>> listPushTokens() {
        return ApiResponse.ok(notificationService.listPushTokens(AuthContext.requireAccountId()));
    }

    @PostMapping("/api/v1/notifications/send")
    public ApiResponse<CloudNotification> sendNotification(
            @RequestBody NotificationApplicationService.SendNotificationCommand cmd
    ) {
        return ApiResponse.ok(notificationService.sendNotification(AuthContext.requireAccountId(), cmd));
    }

    @GetMapping("/api/v1/notifications")
    public ApiResponse<List<CloudNotification>> listNotifications(
            @RequestParam(value = "unreadOnly", defaultValue = "false") boolean unreadOnly,
            @RequestParam(value = "limit", defaultValue = "50") int limit
    ) {
        return ApiResponse.ok(notificationService.listNotifications(AuthContext.requireAccountId(), unreadOnly, limit));
    }

    @PostMapping("/api/v1/notifications/{id}/read")
    public ApiResponse<CloudNotification> markRead(@PathVariable("id") String id) {
        return ApiResponse.ok(notificationService.markRead(AuthContext.requireAccountId(), id));
    }

    @PostMapping("/api/v1/notifications/read-all")
    public ApiResponse<Map<String, Integer>> markAllRead() {
        int updated = notificationService.markAllRead(AuthContext.requireAccountId());
        return ApiResponse.ok(Map.of("updated", updated));
    }
}
