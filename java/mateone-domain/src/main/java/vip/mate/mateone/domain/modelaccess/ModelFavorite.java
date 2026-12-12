package vip.mate.mateone.domain.modelaccess;

public record ModelFavorite(
        String id,
        String accountId,
        String providerId,
        String modelId,
        long createdAt
) {
}
