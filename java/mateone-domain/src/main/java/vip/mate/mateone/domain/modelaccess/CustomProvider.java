package vip.mate.mateone.domain.modelaccess;

public record CustomProvider(
        String id,
        String accountId,
        String name,
        String protocolType,
        String baseUrl,
        String apiKeyEncrypted,
        String modelsJson,
        boolean shareEnabled,
        boolean enabled,
        long createdAt,
        long updatedAt
) {
}
