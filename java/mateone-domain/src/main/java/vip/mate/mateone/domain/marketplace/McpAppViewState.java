package vip.mate.mateone.domain.marketplace;

public record McpAppViewState(
        String id,
        String sessionId,
        String pluginId,
        String viewKey,
        String stateJson,
        long updatedAt
) {
}
