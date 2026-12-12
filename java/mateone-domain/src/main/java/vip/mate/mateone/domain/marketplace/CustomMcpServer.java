package vip.mate.mateone.domain.marketplace;

public record CustomMcpServer(
        String id,
        String accountId,
        String name,
        String transport,
        String endpointOrCommand,
        String envEncrypted,
        boolean enabled,
        long createdAt
) {
    public CustomMcpServer withEnabled(boolean updatedEnabled) {
        return new CustomMcpServer(
                id,
                accountId,
                name,
                transport,
                endpointOrCommand,
                envEncrypted,
                updatedEnabled,
                createdAt
        );
    }
}
