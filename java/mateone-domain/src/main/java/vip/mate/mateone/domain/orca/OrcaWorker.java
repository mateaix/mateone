package vip.mate.mateone.domain.orca;

public record OrcaWorker(
        String id,
        String teamId,
        String name,
        String role,
        String harnessKind,
        String modelId,
        String worktreePath,
        String hostDeviceId,
        String status,
        Long attentionAckAt,
        String lastReportText,
        long createdAt,
        long updatedAt
) {
    public boolean needsAttention() {
        return OrcaWorkerAttention.needsAttention(status, updatedAt, attentionAckAt, lastReportText);
    }
}
