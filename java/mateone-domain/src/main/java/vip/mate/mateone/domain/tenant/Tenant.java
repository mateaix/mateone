package vip.mate.mateone.domain.tenant;

public record Tenant(
        String id,
        String slug,
        String name,
        String plan,
        String status,
        String createdByAccountId,
        long createdAt
) {
}
