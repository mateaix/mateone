package vip.mate.mateone.domain.publishing;

public record CollabRelaySession(
        String id,
        String ownerAccountId,
        String tenantId,
        String deviceId,
        String roomId,
        String relayEndpoint,
        String e2eeKeyFingerprint,
        boolean allowGuests,
        int maxPeers,
        int activePeers,
        String status,
        long expiresAt,
        long lastHeartbeatAt,
        long createdAt,
        long updatedAt
) {
}
