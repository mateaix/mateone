package vip.mate.mateone.domain.modelaccess;

public record ManagedCloudModel(
        String id,
        String modelId,
        String displayName,
        String vendor,
        String protocolType,
        String upstreamBaseUrl,
        String apiKeyEncrypted,
        long inputCostPerMtokMicros,
        long outputCostPerMtokMicros,
        int contextWindow,
        boolean supportsThinking,
        boolean supportsVision,
        boolean enabled,
        int sortOrder,
        long createdAt,
        long updatedAt
) {
}
