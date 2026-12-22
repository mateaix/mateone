package vip.mate.mateone.application.port;

/**
 * Pure port for publishing tenant-scoped realtime events (e.g. SSE broadcasts)
 * from the application layer without coupling to Spring Web MVC.
 */
public interface RealtimeEventPublisherPort {
    void publishTenantEvent(String tenantId, String actorAccountId, String topic, String payloadJson);
}
