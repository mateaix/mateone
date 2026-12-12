package vip.mate.mateone.domain.session;

public record TaskTag(
        String id,
        String accountId,
        String name,
        String color,
        long createdAt
) {
}
