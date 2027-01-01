package vip.mate.mateone.domain.identity;

public record SsoConnection(
        String id,
        String tenantId,
        String orgSlug,
        String emailDomain,
        String providerType,
        String displayName,
        String issuerUrl,
        String authorizationUrl,
        String clientId,
        String region,
        boolean enabled,
        long createdAt,
        long updatedAt
) {
}
