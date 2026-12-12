package vip.mate.mateone.domain.workflow;

public record WorkflowDag(
        String id,
        String tenantId,
        String accountId,
        String name,
        String description,
        String definitionJson,
        String status,
        long createdAt,
        long updatedAt
) {
}
