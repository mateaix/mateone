package vip.mate.mateone.domain.device;

public record SshHost(
        String id,
        String accountId,
        String alias,
        String hostname,
        int port,
        String username,
        String authMethod,
        String credentialsEncrypted,
        String status,
        Long lastConnectedAt,
        long createdAt
) {
}
