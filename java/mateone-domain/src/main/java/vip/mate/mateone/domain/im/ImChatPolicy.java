package vip.mate.mateone.domain.im;

public record ImChatPolicy(
        String id,
        String accountId,
        String tenantId,
        String platform,
        String externalChatId,
        String chatType,
        String triggerMode,
        String allowedSenderIds,
        boolean allowLegacyMembers,
        boolean topicModeEnabled,
        String botId,
        boolean enabled,
        long createdAt,
        long updatedAt
) {
}
