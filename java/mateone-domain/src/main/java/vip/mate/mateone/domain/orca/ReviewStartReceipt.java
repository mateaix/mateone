package vip.mate.mateone.domain.orca;

public record ReviewStartReceipt(
        String id,
        String sessionId,
        String reviewerWorkerId,
        String status,
        long createdAt
) {
}
