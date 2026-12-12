package vip.mate.mateone.domain.bot;

public record BotGroupPlan(
        String id,
        String groupId,
        String title,
        String status,
        long createdAt
) {
}
