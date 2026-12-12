package vip.mate.mateone.domain.pr;

public record AutoReviewProjection(
        String id,
        String sessionId,
        String prRefId,
        String status,
        String summary,
        long updatedAt
) {
}
