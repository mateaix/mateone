package vip.mate.mateone.domain.workflow;

public record WorkflowNode(
        String id,
        String label,
        String nodeType,
        String configJson,
        int maxRetries
) {
}
