package vip.mate.mateone.domain.security;

public record SecurityAuditLog(
        String id,
        String tenantId,
        String accountId,
        String action,
        String resourceType,
        String resourceId,
        String outcome,
        String detailJson,
        String prevHash,
        String entryHash,
        long createdAt
) {
}
