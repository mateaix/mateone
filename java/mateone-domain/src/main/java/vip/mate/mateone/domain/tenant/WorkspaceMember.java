package vip.mate.mateone.domain.tenant;

public record WorkspaceMember(
        String id,
        String tenantId,
        String accountId,
        String role,
        String status,
        long createdAt
) {
    public WorkspaceMember withRole(String newRole) {
        return new WorkspaceMember(id, tenantId, accountId, newRole, status, createdAt);
    }
}
