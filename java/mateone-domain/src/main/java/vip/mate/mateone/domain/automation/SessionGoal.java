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
        Integer maxTurns,
        Long budgetTokens,
        Integer noProgressLimit,
        int turnsUsed,
        long tokensUsed,
        int noProgressStreak,
        String lastReason,
        Long waitingSince,
        Long usageResetAt,
        Long networkFirstFailedAt,
        int networkOnlineAttempts,
        Long checkIntervalMs,
        String verdictJson,
        String checkpointsJson,
        Long nextCheckAt,
        long startedAt,
        long createdAt,
        long updatedAt
) {
}
