package vip.mate.mateone.domain.orca;

public record OrcaTeam(
        String id,
        String sessionId,
        String accountId,
        String title,
        String leadHarness,
        String status,
        long createdAt,
        long updatedAt
) {
}
