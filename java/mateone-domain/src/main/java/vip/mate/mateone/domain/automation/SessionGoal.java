package vip.mate.mateone.domain.automation;

public record SessionGoal(
        String id,
        String sessionId,
        String accountId,
        String title,
        String objective,
        String acceptanceCriteria,
        String status,
        int progressPct,
        String verdictJson,
        String checkpointsJson,
        Long nextCheckAt,
        long createdAt,
        long updatedAt
) {
}
