package vip.mate.mateone.domain.im;

public record ImBinding(
        String id,
        String accountId,
        String platform,
        String externalChannelId,
        String sessionId,
        String botId,
        String credentialsEncrypted,
        String syncCursor,
        boolean enabled,
        long createdAt,
        long updatedAt
) {
}
