package vip.mate.mateone.domain.session;

public record SessionShare(
        String id,
        String sessionId,
        String ownerAccountId,
        String shareToken,
        String visibility,
        Long expiresAt,
        long createdAt
) {
    public boolean isExpired(long nowMs) {
        return expiresAt != null && expiresAt > 0 && nowMs > expiresAt;
    }
}
