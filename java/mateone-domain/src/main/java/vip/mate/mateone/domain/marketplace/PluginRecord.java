package vip.mate.mateone.domain.marketplace;

public record PluginRecord(
        String id,
        String pluginId,
        String name,
        String version,
        int schemaVersion,
        String manifestJson,
        String installedByAccountId,
        boolean enabled,
        long createdAt
) {
    public PluginRecord withEnabled(boolean updatedEnabled) {
        return new PluginRecord(
                id,
                pluginId,
                name,
                version,
                schemaVersion,
                manifestJson,
                installedByAccountId,
                updatedEnabled,
                createdAt
        );
    }
}
