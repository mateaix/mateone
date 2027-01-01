package vip.mate.mateone.domain.release;

public record ClientRelease(
        String id,
        String version,
        String channel,
        String targetOs,
        String targetArch,
        String downloadUrl,
        String signature,
        String sha256,
        String releaseNotes,
        String minSupportedVersion,
        boolean mandatory,
        int rolloutPercent,
        boolean published,
        long publishedAt,
        long createdAt
) {
}
