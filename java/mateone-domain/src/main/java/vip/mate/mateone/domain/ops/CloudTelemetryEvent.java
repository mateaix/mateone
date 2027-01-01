package vip.mate.mateone.domain.ops;

public record CloudTelemetryEvent(
        String id,
        String accountId,
        String tenantId,
        String deviceId,
        String appVersion,
        String platform,
        String eventName,
        boolean success,
        long latencyMs,
        String metadataJson,
        long createdAt
) {
}
