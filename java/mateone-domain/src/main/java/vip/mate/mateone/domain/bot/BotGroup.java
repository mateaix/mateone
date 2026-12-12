package vip.mate.mateone.domain.bot;

public record BotGroup(
        String id,
        String accountId,
        String name,
        String description,
        long createdAt,
        long updatedAt
) {
}
