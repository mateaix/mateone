package vip.mate.mateone.domain.bot;

public record BotProfile(
        String id,
        String accountId,
        String name,
        String avatarJson,
        String rolePrompt,
        String systemInstructions,
        String defaultHarness,
        String defaultModel,
        String skillsJson,
        String toolsJson,
        int version,
        boolean isCloud,
        long createdAt,
        long updatedAt
) {
}
