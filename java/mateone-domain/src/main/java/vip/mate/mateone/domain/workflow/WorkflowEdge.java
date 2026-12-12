package vip.mate.mateone.domain.workflow;

public record WorkflowEdge(
        String fromNodeId,
        String toNodeId,
        String condition
) {
}
