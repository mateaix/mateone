package vip.mate.mateone.domain.bot;

public record BotGroupMessage(
        String id,
        String groupId,
        String threadRootId,
        String senderType,
        String senderId,
        String contentText,
        String metadataJson,
        long createdAt
) {
}
