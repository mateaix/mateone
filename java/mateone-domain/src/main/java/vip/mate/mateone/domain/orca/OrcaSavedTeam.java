package vip.mate.mateone.domain.orca;

public record OrcaSavedTeam(
        String id,
        String accountId,
        String name,
        String topologyJson,
        long createdAt
) {
}
