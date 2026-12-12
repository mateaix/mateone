package vip.mate.mateone.domain.session;

public record AgentSession(
        String id,
        String accountId,
        String deviceId,
        String title,
        String harnessKind,
        String modelId,
        String providerId,
        String workingDir,
        String projectDir,
        String worktreePath,
        String status,
        String source,
        String companionBotId,
        String pinnedAt,
        String snoozedUntil,
        String snoozedAt,
        String userSendAt,
        String lastActivityAt,
        String inboxHandledAt,
        boolean imInboxBound,
        boolean waitingForInput,
        boolean unread,
        boolean running,
        boolean quietRun,
        boolean following,
        boolean projectMuted,
        String turnInboxPolicy,
        long contextWindowUsed,
        long contextWindowLimit,
        String metadataJson,
        long createdAt,
        long updatedAt
) {
    public LiveTaskPriority.TaskInboxState toInboxState() {
        return new LiveTaskPriority.TaskInboxState(
                pinnedAt,
                status,
                snoozedUntil,
                snoozedAt,
                userSendAt,
                lastActivityAt,
                inboxHandledAt,
                imInboxBound
        );
    }

    public LiveTaskPriority.TaskInboxSignals toInboxSignals() {
        return new LiveTaskPriority.TaskInboxSignals(
                waitingForInput,
                running,
                unread,
                following,
                quietRun,
                false,
                projectMuted,
                turnInboxPolicy
        );
    }

    public TaskInboxSection resolveInboxSection(long nowMs) {
        return LiveTaskPriority.taskInboxSection(toInboxState(), toInboxSignals(), nowMs);
    }

    public int priorityRank() {
        return LiveTaskPriority.liveTaskPriorityRank(
                new LiveTaskPriority.PrioritySignals(waitingForInput, unread, running)
        );
    }
}
