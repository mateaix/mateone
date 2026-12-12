package vip.mate.mateone.domain.workflow;

public record WorkflowRun(
        String id,
        String dagId,
        String tenantId,
        String accountId,
        String status,
        String nodeStatesJson,
        long createdAt,
        Long finishedAt
) {
    public WorkflowRun withStatusAndStates(String newStatus, String newNodeStatesJson, Long newFinishedAt) {
        return new WorkflowRun(id, dagId, tenantId, accountId, newStatus, newNodeStatesJson, createdAt, newFinishedAt);
    }
}
