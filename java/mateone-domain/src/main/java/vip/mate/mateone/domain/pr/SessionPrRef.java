package vip.mate.mateone.domain.pr;

public record SessionPrRef(
        String id,
        String sessionId,
        String provider,
        String repoSlug,
        long prNumber,
        String prUrl,
        String state,
        String ciStatus,
        Boolean mergeable,
        long lastCheckedAt
) {
}
