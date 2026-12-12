package vip.mate.mateone.domain.automation;

public record Schedule(
        String id,
        String accountId,
        String name,
        String cronExpr,
        String agentKind,
        String executionMode,
        String workspaceKind,
        String workingDir,
        String promptOrCommand,
        String notifyConfigJson,
        String webhookToken,
        String status,
        Long nextRunAt,
        long createdAt,
        long updatedAt
) {
}
