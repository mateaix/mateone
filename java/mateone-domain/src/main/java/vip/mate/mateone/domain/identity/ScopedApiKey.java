package vip.mate.mateone.domain.identity;

public record ScopedApiKey(
        String id,
        String tenantId,
        String accountId,
        String name,
        String keyPrefix,
        String keyHash,
        String scopesJson,
        boolean revoked,
        Long expiresAt,
        long createdAt
) {
    public ScopedApiKey withRevoked(boolean isRevoked) {
        return new ScopedApiKey(id, tenantId, accountId, name, keyPrefix, keyHash, scopesJson, isRevoked, expiresAt, createdAt);
    }
}
