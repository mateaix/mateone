package vip.mate.mateone.domain.release;

public record CloudFeatureFlag(
        String flagKey,
        boolean enabled,
        int rolloutPercent,
        String targetRegion,
        String targetTenantIds,
        String minClientVersion,
        String payloadJson,
        String description,
        String updatedBy,
        long updatedAt
) {
}
