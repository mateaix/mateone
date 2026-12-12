package vip.mate.mateone.domain.bot;

public record BotGroupMember(
        String groupId,
        String botId,
        String role,
        long joinedAt
) {
}
