package vip.mate.mateone.domain.session;

public record AgentHandoff(
        String id,
        String sessionId,
        String fromHarness,
        String toHarness,
        String summaryText,
        String contextSnapshotJson,
        String status,
        long createdAt
) {
}
