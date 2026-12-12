package vip.mate.mateone.domain.marketplace;

public record GhostCard(
        String id,
        String sessionId,
        String pluginId,
        String cardJson,
        String status,
        long createdAt
) {
    public GhostCard withStatus(String updatedStatus) {
        return new GhostCard(id, sessionId, pluginId, cardJson, updatedStatus, createdAt);
    }
}
